// Test the actual extension in ordinary user-folder Run/Debug workflows.
import {chromium} from '@playwright/test';
import {spawn,execFile} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,open,readdir,symlink} from 'node:fs/promises';
import {promisify} from 'node:util';
import {tmpdir,homedir} from 'node:os';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'../../..');
const output=resolve(root,'output/python-native',process.env.KVICKCHART_TEST_HOST || '');
await mkdir(output,{recursive:true});
const fixture=await mkdtemp(resolve(tmpdir(),'kvickchart-user-folder-'));
const profile=await mkdtemp(resolve(tmpdir(),'kvickchart-adapter-profile-'));
const interpreter=process.env.KVICKCHART_PYTHON || resolve(root,'examples/python/.venv/bin/python');
const python=`import kvickchart as kc\nimport sys\nclass Measurements(kc.Schema):\n    x: kc.Column[float]\n    y: kc.Column[float]\n    label: kc.Column[str]\nchart = kc.Chart(data={"x":[1.,2.,3.,4.],"y":[1.,4.,2.,5.],"label":["A","B","C","D"]}, schema=Measurements, title='User composition', height=420)\nchart = chart.add_series(type='line',x=chart.columns.x,y=chart.columns.y,label='trend')\nchart = chart.add_series(type='scatter',x=chart.columns.x,y=chart.columns.y,label='samples')\ncategory, bar_value, detail = kc.XAxisId('category'), kc.YAxisId('bar-value'), kc.PaneId('detail')\nchart = chart.add_axis(category,type='category',categories=['A','B','C','D'])\nchart = chart.add_axis(bar_value)\nchart = chart.add_pane(detail,x_axes=[category],y_axes=[bar_value])\nchart = chart.add_series(kc.SeriesId('bars'),type='bar',x=chart.columns.label,y=chart.columns.y,x_axis=category,y_axis=bar_value,pane=detail)\nview = chart.show()\nassert "IPython" not in sys.modules\nprint("PRODUCER_FINISHED",flush=True)\n`;
await writeFile(resolve(fixture,'main.py'),python);
await mkdir(resolve(profile,'User'));
await writeFile(resolve(profile,'User/settings.json'),JSON.stringify({'python.defaultInterpreterPath':interpreter,'python.useEnvironmentsExtension':false,'security.workspace.trust.enabled':false,'workbench.startupEditor':'none','extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'telemetry.telemetryLevel':'off','git.openRepositoryInParentFolders':'never','window.restoreWindows':'none','terminal.integrated.defaultProfile.linux':'bash','terminal.integrated.profiles.linux':{bash:{path:'/usr/bin/bash',args:['--noprofile','--norc']}}}));
const portServer=createServer();await new Promise(done=>portServer.listen(0,'127.0.0.1',done));const port=portServer.address().port;await new Promise(done=>portServer.close(done));
const log=await open(resolve(output,'adapter-ui.log'),'w');
const env={...process.env,HOME:profile,USERPROFILE:profile};for(const k of ['ELECTRON_RUN_AS_NODE','VSCODE_IPC_HOOK_CLI','VSCODE_PID','KVICKCHART_DISPLAY','KVICKCHART_IDE_ENDPOINT','KVICKCHART_IDE_TOKEN'])delete env[k];
let extensionDir=process.env.KVICKCHART_EDITOR_EXTENSIONS || resolve(homedir(),'.vscode/extensions');
let adapterArgs=[`--extensionDevelopmentPath=${resolve(import.meta.dirname,'..')}`];
if(process.env.KVICKCHART_TEST_VSIX){
 const installed=extensionDir;extensionDir=await mkdtemp(resolve(tmpdir(),'kvickchart-test-extensions-'));
 for(const entry of await readdir(installed,{withFileTypes:true}))if(entry.isDirectory())await symlink(resolve(installed,entry.name),resolve(extensionDir,entry.name),'dir');
 await promisify(execFile)((process.env.KVICKCHART_EDITOR_CLI || '/usr/share/code/bin/code'),[`--user-data-dir=${profile}`,`--extensions-dir=${extensionDir}`,'--install-extension',resolve(process.env.KVICKCHART_TEST_VSIX),'--force'],{env});
 adapterArgs=[];
}
const app=spawn(process.env.KVICKCHART_EDITOR_EXECUTABLE || '/usr/share/code/code',[...(process.platform==='linux'?['--ozone-platform=x11']:[]),...(process.env.KVICKCHART_SOFTWARE==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]),`--user-data-dir=${profile}`,`--extensions-dir=${extensionDir}`,...adapterArgs,`--remote-debugging-port=${port}`,'--disable-extension','charliermarsh.ruff','--disable-extension','ms-python.vscode-python-envs','--skip-welcome','--skip-release-notes','--new-window',fixture,resolve(fixture,'main.py')],{env,stdio:['ignore',log.fd,log.fd]});
let browser,page;
const delay=ms=>new Promise(done=>setTimeout(done,ms));
try{
 for(let i=0;i<80;i++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await delay(500);}
 browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
 const context=browser.contexts()[0];
 for(let i=0;i<120;i++){
  for(const candidate of context.pages()){
   try{if(await candidate.locator('.monaco-workbench').count()){page=candidate;break;}}catch{}
  }
  if(page)break;
  await delay(500);
 }
 assert(page);
 // Fresh Electron profiles can inherit a narrow OS window; keep chart inputs
 // visible and hittable without depending on another user's window geometry.
 await page.setViewportSize({width:1500,height:950});
 await page.waitForSelector('.monaco-workbench');
 await delay(9000);
 async function command(name){
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.quick-input-widget input:not([type=checkbox]):visible').first().fill('>'+name);
  const label=name.includes(': ')?name.slice(name.indexOf(': ')+2):name;
  const choice=page.locator('.quick-input-list .monaco-list-row').filter({hasText:label}).first();
  await choice.waitFor({state:'visible',timeout:30000});
  await choice.click();
 }
 async function chartFrame(){
  for(let i=0;i<100;i++){
   for(const p of context.pages())for(const frame of p.frames()){
    try{if(await frame.locator('[data-status="rendered"]').count())return frame;}catch{}
   }
   await delay(500);
  }
  await writeFile(resolve(output,'adapter-ui-body.txt'),await page.locator('body').innerText());
  await page.screenshot({path:resolve(output,'adapter-ui-failure.png')});
  throw new Error('No rendered adapter webview');
 }
 async function zoom(frame){
  const canvas=frame.locator('canvas');
  const axis=frame.locator('[data-axis-id="x"][data-pane-id="main"]').first();
  await axis.waitFor({state:'visible'});
  // Focus the actual webview surface and use its documented keyboard zoom.
  // Wheel pixels are covered in the renderer checks; Electron's nested CDP
  // targets make pointer coordinates unreliable in this editor acceptance test.
  await canvas.focus();
  await canvas.press('Enter');
  await frame.waitForFunction(()=>document.querySelector('canvas')?.dataset.exploring==='true');
  const before=await axis.innerHTML();
  await canvas.press('Equal');
  await frame.waitForFunction(before=>document.querySelector('[data-axis-id="x"][data-pane-id="main"]').innerHTML!==before,before);
 }
 // This is the stock Python Run button command, not a special launch config.
 await command('Python: Run Python File in Terminal');
 const runFrame=await chartFrame();
 assert.equal(await runFrame.locator('[data-pane]').count(),2);
 assert.equal(await runFrame.getByRole('button',{name:'trend',exact:true}).count(),1);
 await zoom(runFrame);
 // The actual editor owns these variables; switch its theme through normal commands.
 await page.keyboard.press('Control+k');await page.keyboard.press('Control+t');
 const themeChoice=page.locator('.quick-input-list .monaco-list-row').filter({hasText:'Dark Modern'}).first();
 await themeChoice.waitFor({timeout:20000});await themeChoice.click();
 await runFrame.waitForFunction(()=>getComputedStyle(document.querySelector('[data-kvickchart-chart]')).backgroundColor==='rgb(31, 31, 31)');
 await runFrame.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await runFrame.getByRole('status').filter({hasText:'Copied'}).waitFor({timeout:20000});
 await page.screenshot({path:resolve(output,'adapter-run-python.png')});
 await command('KvickChart: Close All Figures');await delay(500);
 // The stock Debug Python File button generates its own configuration.
 await page.keyboard.press('Control+p');await page.locator('.quick-input-widget input:not([type=checkbox]):visible').first().fill(resolve(fixture,'main.py'));await page.keyboard.press('Enter');await delay(500);
 await command('Python Debugger: Debug Python File');
 await chartFrame();
 await page.locator('.debug-toolbar').waitFor({state:'hidden',timeout:30000});
 await command('KvickChart: Close All Figures');await delay(500);
 // User-owned configuration with custom arguments/environment; never rewritten.
 await mkdir(resolve(fixture,'.vscode'));
 const launch={version:'0.2.0',configurations:[{name:'My own Python configuration',type:'debugpy',request:'launch',program:'${workspaceFolder}/main.py',python:interpreter,cwd:'${workspaceFolder}',args:['custom-argument'],env:{USER_SETTING:'kept'},console:'internalConsole',justMyCode:false}]};
 const launchText=JSON.stringify(launch,null,2)+'\n';await writeFile(resolve(fixture,'.vscode/launch.json'),launchText);
 await writeFile(resolve(fixture,'main.py'),python.replace('chart = kc.Chart(', 'assert sys.argv[1] == "custom-argument"\nimport os\nassert os.environ["USER_SETTING"] == "kept"\nchart = kc.Chart('));
 await delay(1500);
 await page.keyboard.press('Control+p');await page.locator('.quick-input-widget input:not([type=checkbox]):visible').first().fill(resolve(fixture,'main.py'));await page.keyboard.press('Enter');await delay(500);
 await page.keyboard.press('F5');
 const debugFrame=await chartFrame();
 await page.locator('.debug-toolbar').waitFor({state:'hidden',timeout:30000});
 await zoom(debugFrame);
 assert.equal(await readFile(resolve(fixture,'.vscode/launch.json'),'utf8'),launchText);
 await page.screenshot({path:resolve(output,'adapter-user-debug.png')});
 if(process.env.KVICKCHART_TEST_CONSOLE){
  await command('KvickChart: Close All Figures');
  await writeFile(resolve(fixture,'main.py'),python.replace('assert \"IPython\" not in sys.modules\n',''));
  await delay(1500);
  await command('Python: Run Python File in Console');
  const nativeFrame=await chartFrame();
  await zoom(nativeFrame);
  const records=await readdir(resolve(profile,'.kvickchart/vscode'));
  const owner=JSON.parse(await readFile(resolve(profile,'.kvickchart/vscode',records[0]),'utf8'));
  const health=await (await fetch(owner.endpoint+'/health',{headers:{Authorization:'Bearer '+owner.token}})).json();
  assert.equal(health.figures,0,'Console HTML must be owned by Positron, not the companion');
  await writeFile(resolve(output,'positron-console-body.txt'),await page.locator('body').innerText());
  await page.screenshot({path:resolve(output,'positron-console.png')});
 }
 const report={nativeConsolePlots:Boolean(process.env.KVICKCHART_TEST_CONSOLE),editorExecutable:process.env.KVICKCHART_EDITOR_EXECUTABLE || '/usr/share/code/code',installedVSIX:Boolean(process.env.KVICKCHART_TEST_VSIX),liveEditorTheme:true,clipboardPngWrite:true,normalRunPythonFile:true,standardDebugPythonFile:true,userDebugConfiguration:true,launchFileUnchanged:true,customArgsAndEnvironmentPreserved:true,zoomAfterDebugExit:true,zoomInput:"focused canvas keyboard",noNotebook:true,fixture,profile};
 await writeFile(resolve(output,'adapter-ui-report.json'),JSON.stringify(report,null,2));console.log(report);
 await command('KvickChart: Close All Figures');
}catch(error){if(page){await writeFile(resolve(output,'adapter-ui-body.txt'),await page.locator('body').innerText());await page.screenshot({path:resolve(output,'adapter-ui-failure.png')});}throw error;}
finally{app.kill('SIGTERM');if(browser)await browser.close();await log.close();}
