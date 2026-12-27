const vscode = require('vscode');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const compatibility = require('./compatibility.json');
const MAX_BODY = 160_000_000 + 1_048_580;
const MAX_RESIDENT = 256_000_000;

function activate(context) {
  const token = crypto.randomBytes(32).toString('hex');
  const figures = new Map();
  const registry = path.join(os.homedir(), '.kvickchart', 'vscode');
  const record = path.join(registry, crypto.randomUUID() + '.json');
  let stopping = false;
  let endpoint;
  let resident = 0;
  let uploads = 0;
  const log = vscode.window.createOutputChannel('KvickChart');
  context.subscriptions.push(log);
  function respond(response, status, value) {
    if (!response.destroyed) {
      response.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      response.end(JSON.stringify(value));
    }
  }
  function closeFigure(id) {
    const previous = figures.get(id);
    if (previous) {
      resident -= previous.bytes;
      figures.delete(id);
      previous.panel.dispose();
    }
  }
  function showFigure(metadata, values) {
    const {id, title, height} = metadata;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)
        || typeof title !== 'string' || title.length > 1000 || !Number.isInteger(height) || height < 200 || height > 2000) {
      throw new Error('Invalid figure identity, title or height');
    }
    let spec;
    if (metadata.version === 1) {
      const count=metadata.count;
      if (!Number.isInteger(count) || count < 2 || count > 20_000_000 || values.length !== count*8) throw new Error('Invalid numeric length');
      spec={version:2,title,height,layout:{},initialState:{},interaction:{},
        definition:{axes:[{id:'x',dimension:'x'},{id:'y',dimension:'y'}],panes:[{id:'main',xAxes:['x'],yAxes:['y']}],series:[{id:'line',type:'line',pane:'main',x:'x',y:'y',xAxis:'x',yAxis:'y',markers:false}]},
        columns:[{name:'x',kind:'range',start:0,step:1,length:count},{name:'y',kind:'numeric',length:count,offset:0,byteLength:values.length}]};
    } else if (metadata.version === 2) {
      const {definition,columns}=metadata;
      if (!definition || !Array.isArray(definition.axes) || !definition.axes.length || definition.axes.length>64
          || !Array.isArray(definition.panes) || !definition.panes.length || definition.panes.length>16
          || !Array.isArray(definition.series) || !definition.series.length || definition.series.length>256
          || !Array.isArray(columns) || !columns.length || columns.length>256) throw new Error('Invalid chart definition or columns');
      let offset=0,total=0;const names=new Set();
      for(const column of columns){
        if(!column || typeof column.name!=='string' || !column.name || names.has(column.name) || ['__proto__','constructor','prototype'].includes(column.name)
            || !Number.isInteger(column.length) || column.length<0 || column.length>20_000_000) throw new Error('Invalid column descriptor');
        names.add(column.name);
        if(column.kind==='range'){
          if(!Number.isFinite(column.start) || !Number.isFinite(column.step) || !Number.isFinite(column.start+column.step*Math.max(0,column.length-1))) throw new Error('Invalid range column');
          continue;
        }
        total+=column.length;
        if(total>20_000_000 || !Number.isInteger(column.offset) || column.offset!==offset || !Number.isInteger(column.byteLength) || column.byteLength<0 || offset+column.byteLength>values.length) throw new Error('Invalid column byte layout');
        if(column.kind==='numeric'){
          if(column.byteLength!==column.length*8)throw new Error('Invalid numeric byte length');
        } else if(column.kind==='text'){
          const decoded=JSON.parse(values.subarray(offset,offset+column.byteLength).toString('utf8'));
          if(!Array.isArray(decoded) || decoded.length!==column.length || decoded.some(v=>v!==null && typeof v!=='string')) throw new Error('Invalid categorical values');
        } else throw new Error('Unsupported column encoding');
        offset+=column.byteLength;
      }
      if(offset!==values.length)throw new Error('Unexpected trailing column bytes');
      spec={...metadata};delete spec.id;
    } else throw new Error('Unsupported chart payload version; update the Python package and viewer together');
    const previous = figures.get(id);
    const nextResident = resident - (previous?.bytes || 0) + values.length;
    if (nextResident > MAX_RESIDENT || (!previous && figures.size >= 16)) throw new Error('Viewer resident-data limit reached; close unused figures');
    const panel = previous?.panel || vscode.window.createWebviewPanel('kvickchart.figure', title || 'KvickChart',
      {viewColumn:vscode.ViewColumn.Beside,preserveFocus:true},
      {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[vscode.Uri.joinPath(context.extensionUri,'assets')]});
    panel.title = title || 'KvickChart';
    const nonce = crypto.randomBytes(24).toString('base64');
    const runtime = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri,'assets','viewer.js'));
    const payload = JSON.stringify({...spec,data:values.toString('base64')}).replace(/</g,'\\u003c');
    panel.webview.html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src data: blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;"><style>body{margin:0;padding:12px;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);color-scheme:light dark}#chart{width:100%;min-height:${height+32}px}</style></head><body><div id="chart">Loading KvickChart…</div><script nonce="${nonce}" src="${runtime}"></script><script nonce="${nonce}">KvickChartViewer.mount(document.getElementById('chart'),${payload});</script></body></html>`;
    resident = nextResident;
    figures.set(id,{panel,bytes:values.length});
    if (!previous) panel.onDidDispose(() => {
      const current = figures.get(id);
      if (current?.panel === panel) {resident -= current.bytes;figures.delete(id);}
    });
    panel.reveal(undefined,true);
  }
  const server = http.createServer(async (request,response) => {
    if (request.headers.authorization !== `Bearer ${token}` || request.headers.origin
        || request.headers.host !== `127.0.0.1:${server.address()?.port}`) return respond(response,403,{error:'Not authorized'});
    if (stopping) return respond(response,503,{error:'Viewer is stopping'});
    if (request.method === 'GET' && request.url === '/health') return respond(response,200,{protocol:compatibility.protocol,viewerApi:compatibility.viewerApi,adapterVersion:compatibility.adapterVersion,chartVersions:[1,compatibility.chartVersion],figures:figures.size,residentBytes:resident});
    if (request.method === 'DELETE' && /^\/figures\/[a-f0-9-]{36}$/.test(request.url || '')) {
      closeFigure(request.url.slice('/figures/'.length));
      return respond(response,200,{closed:true});
    }
    if (request.method !== 'POST' || request.url !== '/figures') return respond(response,404,{error:'Not found'});
    if (uploads >= 2) {request.resume();return respond(response,429,{error:'Viewer is receiving other figures; retry after those calls finish'});}
    uploads++;
    try {
      const chunks=[];let size=0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY) {respond(response,413,{error:'Figure exceeds protocol limit'});request.destroy();return;}
        chunks.push(chunk);
      }
      const body=Buffer.concat(chunks);
      if (body.length < 4) throw new Error('Truncated frame');
      const length=body.readUInt32LE(0);
      if (length > 1_048_576 || body.length < length+4) throw new Error('Invalid metadata length');
      const metadata=JSON.parse(body.subarray(4,4+length).toString('utf8'));
      showFigure(metadata,body.subarray(4+length));
      respond(response,200,{id:metadata.id,shown:true});
    } catch (error) {log.appendLine(String(error));respond(response,400,{error:String(error.message || error)});}
    finally {uploads--;}
  });
  server.requestTimeout=30000;
  server.headersTimeout=10000;
  const ready = new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(0,'127.0.0.1',async () => {
      try {
        endpoint=`http://127.0.0.1:${server.address().port}`;
        await fs.mkdir(registry,{recursive:true,mode:0o700});
        await fs.writeFile(record,JSON.stringify({protocol:compatibility.protocol,endpoint,token,pid:process.pid,
          workspaces:(vscode.workspace.workspaceFolders || []).filter(f=>f.uri.scheme==='file').map(f=>f.uri.fsPath)}),{mode:0o600});
        if (stopping) {await fs.unlink(record).catch(()=>{});return resolve();}
        const collection=context.environmentVariableCollection;
        collection.persistent=false;
        collection.description='Connect Python figures to this VS Code window';
        for (const [name,value] of Object.entries({KVICKCHART_IDE_ENDPOINT:endpoint,KVICKCHART_IDE_TOKEN:token,KVICKCHART_IDE_NAME:vscode.env?.appName || 'VS Code'})) {
          collection.replace(name,value,{applyAtProcessCreation:true,applyAtShellIntegration:true});
        }
        log.appendLine('Display adapter ready');
        resolve();
      } catch(error) {server.close();reject(error);}
    });
  });
  ready.catch(error=>log.appendLine(`Adapter startup failed: ${error}`));
  const provider={async resolveDebugConfigurationWithSubstitutedVariables(_folder,configuration) {
    try {await ready;} catch {
      // Display startup failure must not prevent an unrelated Python launch.
      return configuration;
    }
    if (configuration.request !== 'launch') return configuration;
    return {...configuration,env:{...configuration.env,KVICKCHART_IDE_ENDPOINT:endpoint,KVICKCHART_IDE_TOKEN:token,KVICKCHART_IDE_NAME:vscode.env?.appName || 'VS Code'}};
  }};
  for (const type of ['debugpy','python']) context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider(type,provider));
  context.subscriptions.push(vscode.commands.registerCommand('kvickchart.closeFigures',()=>{for(const id of [...figures.keys()])closeFigure(id);}));
  context.subscriptions.push({dispose(){
    stopping=true;
    context.environmentVariableCollection.clear();
    for(const id of [...figures.keys()]) closeFigure(id);
    server.close();server.closeAllConnections();
    fs.unlink(record).catch(()=>{});
  }});
}
module.exports={activate};
