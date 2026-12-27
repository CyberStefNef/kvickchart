// Test the actual extension in ordinary user-folder Run/Debug workflows.
import {execFile} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,readdir,symlink} from 'node:fs/promises';
import {promisify} from 'node:util';
import {tmpdir,homedir} from 'node:os';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chartFrame,command,createProfile,delay,interpreter,launchEditor,quickInput,useDarkTheme} from './editor.mjs';
const root=resolve(import.meta.dirname,'../../..');
const output=resolve(root,'output/python-native',process.env.KVICKCHART_TEST_HOST || '');
await mkdir(output,{recursive:true});
const fixture=await mkdtemp(resolve(tmpdir(),'kvickchart-user-folder-'));
const main=resolve(fixture,'main.py');
const python=`import kvickchart as kc\nimport sys\nclass Measurements(kc.Schema):\n    x: kc.Column[float]\n    y: kc.Column[float]\n    label: kc.Column[str]\nchart = kc.Chart(data={"x":[1.,2.,3.,4.],"y":[1.,4.,2.,5.],"label":["A","B","C","D"]}, schema=Measurements, title='User composition', height=420)\nchart = chart.add_series(type='line',x=chart.columns.x,y=chart.columns.y,label='trend')\nchart = chart.add_series(type='scatter',x=chart.columns.x,y=chart.columns.y,label='samples')\ncategory, bar_value, detail = kc.XAxisId('category'), kc.YAxisId('bar-value'), kc.PaneId('detail')\nchart = chart.add_axis(category,type='category',categories=['A','B','C','D'])\nchart = chart.add_axis(bar_value)\nchart = chart.add_pane(detail,x_axes=[category],y_axes=[bar_value])\nchart = chart.add_series(kc.SeriesId('bars'),type='bar',x=chart.columns.label,y=chart.columns.y,x_axis=category,y_axis=bar_value,pane=detail)\nview = chart.show()\nassert "IPython" not in sys.modules\nprint("PRODUCER_FINISHED",flush=True)\n`;
await writeFile(main,python);
const {profile,env}=await createProfile({'terminal.integrated.defaultProfile.linux':'bash','terminal.integrated.profiles.linux':{bash:{path:'/usr/bin/bash',args:['--noprofile','--norc']}}});
let extensionDir=process.env.KVICKCHART_EDITOR_EXTENSIONS || resolve(homedir(),'.vscode/extensions');
let adapterArgs=[`--extensionDevelopmentPath=${resolve(import.meta.dirname,'..')}`];
if(process.env.KVICKCHART_TEST_VSIX){
 const installed=extensionDir;extensionDir=await mkdtemp(resolve(tmpdir(),'kvickchart-test-extensions-'));
 for(const entry of await readdir(installed,{withFileTypes:true}))if(entry.isDirectory())await symlink(resolve(installed,entry.name),resolve(extensionDir,entry.name),'dir');
 await promisify(execFile)((process.env.KVICKCHART_EDITOR_CLI || '/usr/share/code/bin/code'),[`--user-data-dir=${profile}`,`--extensions-dir=${extensionDir}`,'--install-extension',resolve(process.env.KVICKCHART_TEST_VSIX),'--force'],{env});
 adapterArgs=[];
}
const executable=process.env.KVICKCHART_EDITOR_EXECUTABLE || '/usr/share/code/code';
const {page,close}=await launchEditor({executable,profile,env,software:process.env.KVICKCHART_SOFTWARE==='1',logFile:resolve(output,'adapter-ui.log'),args:[`--extensions-dir=${extensionDir}`,...adapterArgs,'--disable-extension','charliermarsh.ruff','--disable-extension','ms-python.vscode-python-envs',fixture,main]});
async function openMain(){
 await page.keyboard.press('Control+p');await quickInput(page).fill(main);await page.keyboard.press('Enter');await delay(500);
}
try{
 // The Python extension is ready once it shows the version of its interpreter.
 await page.locator('.statusbar-item').filter({hasText:/^\s*\d+\.\d+\.\d+/}).first().waitFor({timeout:60000});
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
 await command(page,'Python: Run Python File in Terminal');
 const runFrame=await chartFrame(page);
 assert.equal(await runFrame.locator('[data-pane]').count(),2);
 assert.equal(await runFrame.getByRole('button',{name:'trend',exact:true}).count(),1);
 await zoom(runFrame);
 await useDarkTheme(page);
 await runFrame.waitForFunction(()=>getComputedStyle(document.querySelector('[data-kvickchart-chart]')).backgroundColor==='rgb(31, 31, 31)');
 await runFrame.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await runFrame.getByRole('status').filter({hasText:'Copied'}).waitFor({timeout:20000});
 await page.screenshot({path:resolve(output,'adapter-run-python.png')});
 await command(page,'KvickChart: Close All Figures');await delay(500);
 // The stock Debug Python File button generates its own configuration.
 await openMain();
 await command(page,'Python Debugger: Debug Python File');
 await chartFrame(page);
 await page.locator('.debug-toolbar').waitFor({state:'hidden',timeout:30000});
 await command(page,'KvickChart: Close All Figures');await delay(500);
 // User-owned configuration with custom arguments/environment; never rewritten.
 await mkdir(resolve(fixture,'.vscode'));
 const launch={version:'0.2.0',configurations:[{name:'My own Python configuration',type:'debugpy',request:'launch',program:'${workspaceFolder}/main.py',python:interpreter,cwd:'${workspaceFolder}',args:['custom-argument'],env:{USER_SETTING:'kept'},console:'internalConsole',justMyCode:false}]};
 const launchText=JSON.stringify(launch,null,2)+'\n';await writeFile(resolve(fixture,'.vscode/launch.json'),launchText);
 await writeFile(main,python.replace('chart = kc.Chart(', 'assert sys.argv[1] == "custom-argument"\nimport os\nassert os.environ["USER_SETTING"] == "kept"\nchart = kc.Chart('));
 await delay(1500);
 await openMain();
 await page.keyboard.press('F5');
 const debugFrame=await chartFrame(page);
 await page.locator('.debug-toolbar').waitFor({state:'hidden',timeout:30000});
 await zoom(debugFrame);
 assert.equal(await readFile(resolve(fixture,'.vscode/launch.json'),'utf8'),launchText);
 await page.screenshot({path:resolve(output,'adapter-user-debug.png')});
 if(process.env.KVICKCHART_TEST_CONSOLE){
  await command(page,'KvickChart: Close All Figures');
  await writeFile(main,python.replace('assert \"IPython\" not in sys.modules\n',''));
  await delay(1500);
  await command(page,'Python: Run Python File in Console');
  const nativeFrame=await chartFrame(page);
  await zoom(nativeFrame);
  const records=await readdir(resolve(profile,'.kvickchart/vscode'));
  const owner=JSON.parse(await readFile(resolve(profile,'.kvickchart/vscode',records[0]),'utf8'));
  const health=await (await fetch(owner.endpoint+'/health',{headers:{Authorization:'Bearer '+owner.token}})).json();
  assert.equal(health.figures,0,'Console HTML must be owned by Positron, not the companion');
  await writeFile(resolve(output,'positron-console-body.txt'),await page.locator('body').innerText());
  await page.screenshot({path:resolve(output,'positron-console.png')});
 }
 console.log('PASS: run, debug, own launch configuration, theme and PNG copy',{executable,installedVSIX:Boolean(process.env.KVICKCHART_TEST_VSIX),nativeConsolePlots:Boolean(process.env.KVICKCHART_TEST_CONSOLE),fixture,profile});
 await command(page,'KvickChart: Close All Figures');
}catch(error){
 await writeFile(resolve(output,'adapter-ui-body.txt'),await page.locator('body').innerText());
 await page.screenshot({path:resolve(output,'adapter-ui-failure.png')});
 throw error;
}
finally{await close();}
