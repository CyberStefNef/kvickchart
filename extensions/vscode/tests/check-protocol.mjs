// Actual HTTP host and Python client with a fake VS Code UI; no editor mutation.
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const require=createRequire(import.meta.url),home=await mkdtemp(resolve(tmpdir(),'kc-protocol-'));
const providers=new Map(),mutations=new Map(),panels=[];
const subscriptions=[];
const disposable=()=>({dispose(){}});
const vscode={
 env:{appName:'Cursor'},
 window:{createOutputChannel:()=>({appendLine(){},dispose(){}}),createWebviewPanel:()=>{
  let disposed=false;const listeners=[];
  const p={webview:{asWebviewUri:()=> 'https://runtime.test/viewer.js'},reveal(){},onDidDispose(fn){listeners.push(fn);},dispose(){if(!disposed){disposed=true;for(const l of listeners)l();}}};panels.push(p);return p;
 }},
 workspace:{workspaceFolders:[{uri:{scheme:'file',fsPath:home}}]},
 ViewColumn:{Beside:2},Uri:{joinPath:(uri,...parts)=>({fsPath:resolve(uri.fsPath,...parts)})},
 debug:{registerDebugConfigurationProvider:(name,provider)=>{providers.set(name,provider);return disposable();}},
 commands:{registerCommand:()=>disposable()},
};
const module={exports:{}};
vm.runInNewContext(await readFile(new URL('../extension.cjs',import.meta.url),'utf8'),{module,exports:module.exports,require:name=>name==='./compatibility.json'?JSON.parse(require('node:fs').readFileSync(new URL('../compatibility.json',import.meta.url),'utf8')):name==='vscode'?vscode:name==='node:os'?{homedir:()=>home}:require(name),Buffer,console,process,structuredClone});
module.exports.activate({extensionUri:{fsPath:resolve(import.meta.dirname,'..')},subscriptions,environmentVariableCollection:{replace:(k,v)=>mutations.set(k,v),clear:()=>mutations.clear()}});
try{
 const original={name:'User',type:'debugpy',request:'launch',program:'/own/main.py',python:'/own/python',cwd:home,args:['a'],env:{OWN:'kept'},envFile:'/own/.env',console:'internalConsole',subProcess:true};
 const serialized=JSON.stringify(original);
 const configured=await providers.get('debugpy').resolveDebugConfigurationWithSubstitutedVariables(undefined,original);
 assert.equal(JSON.stringify(original),serialized);
 assert.equal(configured.env.KVICKCHART_IDE_NAME,'Cursor');
 assert.equal(mutations.get('KVICKCHART_IDE_NAME'),'Cursor');
 assert.deepEqual(configured.args,original.args);assert.equal(configured.subProcess,true);assert.equal(configured.env.OWN,'kept');assert.equal(configured.envFile,original.envFile);
 assert.equal((await providers.get('debugpy').resolveDebugConfigurationWithSubstitutedVariables(undefined,{request:'attach'})).request,'attach');
 const url=configured.env.KVICKCHART_IDE_ENDPOINT,token=configured.env.KVICKCHART_IDE_TOKEN;
 async function request(path,method='GET',body,extra={}){return fetch(url+path,{method,body,headers:{Authorization:'Bearer '+token,...extra}});}
 assert.equal((await fetch(url+'/health')).status,403);
 assert.equal((await request('/health','GET',undefined,{Origin:'https://elsewhere.test'})).status,403);
 assert.equal((await request('/figures','POST',Buffer.from([1,2]))).status,400);
 function frame(id,count=4){const meta=Buffer.from(JSON.stringify({version:1,id,title:'Chart </script>',height:440,count}));const size=Buffer.alloc(4);size.writeUInt32LE(meta.length);return Buffer.concat([size,meta,Buffer.alloc(32)]);}
 assert.equal((await (await request('/health')).json()).viewerApi,1);
 const id='11111111-1111-4111-8111-111111111111';
 assert.equal((await request('/figures','POST',frame(id,5))).status,400);
 assert.equal((await request('/figures','POST',frame(id))).status,200);
 assert.equal((await request('/figures','POST',frame(id))).status,200);assert.equal(panels.length,1,'Same figure ID reuses panel');
 assert(!panels[0].webview.html.includes('Chart </script>'));
 assert.equal((await (await request('/health')).json()).residentBytes,32);
 assert.equal((await request('/figures/'+id,'DELETE')).status,200);
 assert.equal((await (await request('/health')).json()).figures,0);
 // Version 2 carries mixed column encodings, a definition and multiple panes.
 const text=Buffer.from(JSON.stringify(['A','B']));const numbers=Buffer.alloc(16);numbers.writeDoubleLE(2,0);numbers.writeDoubleLE(4,8);
 const definition={axes:[{id:'x',dimension:'x',type:'category',categories:['A','B']},{id:'y',dimension:'y'}],panes:[{id:'main',xAxes:['x'],yAxes:['y']}],series:[{id:'bars',type:'bar',x:'label',y:'value',xAxis:'x',yAxis:'y',pane:'main'}]};
 const spec={version:2,id,title:'Composed',height:440,definition,columns:[{name:'label',kind:'text',length:2,offset:0,byteLength:text.length},{name:'value',kind:'numeric',length:2,offset:text.length,byteLength:16}]};
 function version2(value=spec,data=Buffer.concat([text,numbers])){const meta=Buffer.from(JSON.stringify(value));const size=Buffer.alloc(4);size.writeUInt32LE(meta.length);return Buffer.concat([size,meta,data]);}
 assert.equal((await request('/figures','POST',version2())).status,200);
 const current=panels.at(-1).webview.html;
 assert(current.includes('"type":"bar"'));
 assert.equal((await (await request('/health')).json()).residentBytes,text.length+16);
 const invalid=structuredClone(spec);invalid.columns[1].byteLength=8;
 assert.equal((await request('/figures','POST',version2(invalid))).status,400);
 const duplicate=structuredClone(spec);duplicate.columns[1].name='label';
 assert.equal((await request('/figures','POST',version2(duplicate))).status,400);
 assert.equal((await request('/figures','POST',version2(spec,Buffer.concat([text,numbers,Buffer.from([1])])))).status,400);
 assert.equal((await request('/figures/'+id,'DELETE')).status,200);
 // Let the server handle requests while Python exercises registry discovery.
 const {spawn}=await import('node:child_process');
 const interpreter=process.env.KVICKCHART_PYTHON || resolve(import.meta.dirname,'../../../examples/python/.venv/bin/python');
 // A coding agent running this check must not switch show() to image files.
 const withoutAgent=Object.fromEntries(['AI_AGENT','CLAUDECODE','CODEX_THREAD_ID','CODEX_CI','CODEX_SANDBOX','CURSOR_AGENT','GEMINI_CLI','OPENCODE','COPILOT_CLI','AUGMENT_AGENT','ANTIGRAVITY_AGENT'].map(name=>[name,'']));
 const child=spawn(interpreter,['-c',"import kvickchart as kc; import sys; c=kc.plot([1.,2.,3.,4.]); h=c.show(); assert 'IPython' not in sys.modules; other=c.show(); h.close(); print('PYTHON_CLIENT_OK')"],{cwd:home,env:{...process.env,...withoutAgent,HOME:home,TERM_PROGRAM:'vscode',KVICKCHART_DISPLAY:'auto',KVICKCHART_IDE_ENDPOINT:'',KVICKCHART_IDE_TOKEN:''},stdio:['ignore','pipe','pipe']});
 let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
 const code=await new Promise(done=>child.on('exit',done));assert.equal(code,0,err);assert(out.includes('PYTHON_CLIENT_OK'));
 assert.equal((await (await request('/health')).json()).figures,0);
 // A disk/registry failure in the viewer must not take over normal debugging.
 const failedModule={exports:{}},failedSubscriptions=[];
 vm.runInNewContext(await readFile(new URL('../extension.cjs',import.meta.url),'utf8'),{module:failedModule,exports:failedModule.exports,
  require:name=>name==='vscode'?vscode:name==='node:fs/promises'?{...require(name),mkdir:async()=>{throw new Error('Registry unavailable');}}:name==='./compatibility.json'?JSON.parse(require('node:fs').readFileSync(new URL('../compatibility.json',import.meta.url),'utf8')):require(name),Buffer,console,process,structuredClone});
 failedModule.exports.activate({extensionUri:{fsPath:resolve(import.meta.dirname,'..')},subscriptions:failedSubscriptions,environmentVariableCollection:{replace(){throw new Error('No capability should be injected');},clear(){}}});
 assert.equal(await providers.get('debugpy').resolveDebugConfigurationWithSubstitutedVariables(undefined,original),original);
 for(const disposable of failedSubscriptions.reverse())disposable.dispose();
 console.log(JSON.stringify({startupFailureDoesNotBlockDebugger:true,authentication:true,originRejection:true,frameValidation:true,compositionTransport:true,mixedColumns:true,panelReuse:true,disposeAccounting:true,userDebugConfigPreserved:true,pythonRegistryDiscovery:true,pythonWithoutIPython:true}));
}finally{for(const d of subscriptions.reverse())d.dispose();}
