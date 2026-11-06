// Actual stock VS Code notebook UI; no KvickChart companion installed.
import {chromium,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,open,readdir,symlink} from 'node:fs/promises';
import {tmpdir,homedir} from 'node:os';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'../../..');
const output=resolve(root,'output/python-native/vscode-notebook');await mkdir(output,{recursive:true});
const fixture=await mkdtemp(resolve(tmpdir(),'kvickchart-notebook-'));
const profile=await mkdtemp(resolve(tmpdir(),'kvickchart-notebook-profile-'));
const extensions=await mkdtemp(resolve(tmpdir(),'kvickchart-notebook-extensions-'));
const interpreter=process.env.KVICKCHART_PYTHON || resolve(root,'examples/python/.venv/bin/python');
await symlink(resolve(interpreter,'../..'),resolve(fixture,'.venv'),'dir');
const sources=resolve(homedir(),'.vscode/extensions');
const versions={};
for(const entry of await readdir(sources))if(/^ms-python\.(python-|debugpy-)|^ms-toolsai\.(jupyter-|jupyter$)/.test(entry)){
 const path=resolve(sources,entry);const pkg=JSON.parse(await readFile(resolve(path,'package.json'),'utf8'));
 await symlink(path,resolve(extensions,entry),'dir');versions[pkg.publisher+'.'+pkg.name]=pkg.version;
}
const source=`import kvickchart as kc
chart = kc.Chart(data={'x':[0.,1.,2.,3.], 'y':[0.,2.,1.,3.]}, title='Notebook preview')
chart = chart.add_series(type='line',x=chart.columns.x,y=chart.columns.y,label='Signal',color='#2563eb')
chart = chart.add_series(type='scatter',x=chart.columns.x,y=chart.columns.y,label='Samples',color='#db2777')
view = chart.show()
chart = chart.with_options(theme={'background':'#ffffff'})
other = chart.show()
`;
await writeFile(resolve(fixture,'main.ipynb'),JSON.stringify({nbformat:4,nbformat_minor:5,metadata:{kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells:[{cell_type:'code',id:'chart-cell',metadata:{},source:source.split('\n').map(s=>s+'\n'),execution_count:null,outputs:[]}]}));
await mkdir(resolve(profile,'User'));
await writeFile(resolve(profile,'User/settings.json'),JSON.stringify({'python.defaultInterpreterPath':interpreter,'workbench.editorAssociations':{'*.ipynb':'jupyter-notebook'},'files.watcherExclude':{'**/.venv/**':true},'search.exclude':{'**/.venv':true},'python.useEnvironmentsExtension':false,'security.workspace.trust.enabled':false,'workbench.startupEditor':'none','workbench.colorTheme':'Default Light Modern','extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'telemetry.telemetryLevel':'off','git.openRepositoryInParentFolders':'never','window.restoreWindows':'none','jupyter.askForKernelRestart':false}));
const socket=createServer();await new Promise(done=>socket.listen(0,'127.0.0.1',done));const port=socket.address().port;await new Promise(done=>socket.close(done));
const log=await open(resolve(output,'editor.log'),'w');
const env={...process.env,HOME:profile,USERPROFILE:profile};
for(const key of ['ELECTRON_RUN_AS_NODE','VSCODE_IPC_HOOK_CLI','VSCODE_PID','WAYLAND_DISPLAY','KVICKCHART_DISPLAY','KVICKCHART_IDE_ENDPOINT','KVICKCHART_IDE_TOKEN'])delete env[key];
const app=spawn('/usr/share/code/code',['--ozone-platform=x11','--use-angle=swiftshader','--enable-unsafe-swiftshader',`--user-data-dir=${profile}`,`--extensions-dir=${extensions}`,`--remote-debugging-port=${port}`,'--skip-welcome','--skip-release-notes','--new-window',fixture,resolve(fixture,'main.ipynb')],{env,stdio:['ignore',log.fd,log.fd]});
const delay=ms=>new Promise(done=>setTimeout(done,ms));let browser,page;
try{
 for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await delay(300);}
 browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);const context=browser.contexts()[0];
 for(let i=0;i<100;i++){page=context.pages().find(p=>p.url().includes('workbench'));if(page)break;await delay(300);}
 assert(page);await page.setViewportSize({width:1500,height:1000});await page.locator('.notebook-editor').first().waitFor({timeout:60000});await delay(7000);
 async function command(name){await page.keyboard.press('Control+Shift+P');await page.locator('.quick-input-widget input:visible').first().fill('>'+name);await page.locator('.quick-input-list .monaco-list-row').filter({hasText:name.split(': ').at(-1)}).first().click();}
 await command('Notebook: Select Notebook Kernel');await delay(1000);
 console.log('KERNEL_PICKER',await page.locator('.quick-input-widget').innerText());
 let rows=page.locator('.quick-input-list .monaco-list-row');
 if(await rows.filter({hasText:'Python Environments'}).count()){await rows.filter({hasText:'Python Environments'}).first().click();await delay(2000);}
 if(await rows.filter({hasText:'Select Another Kernel'}).count()){await rows.filter({hasText:'Select Another Kernel'}).first().click();await rows.filter({hasText:'Python Environments'}).first().click();await delay(2000);}
 console.log('PYTHON_PICKER',await page.locator('.quick-input-widget').innerText());
 await rows.filter({hasText:'.venv'}).first().click({timeout:30000});await delay(1000);
 await command('Notebook: Run All');
 let frame;
 for(let i=0;i<160;i++){
  for(const p of context.pages())for(const f of p.frames()){try{if(await f.locator('[data-status="rendered"]').count()===2)frame=f;}catch{}}
  if(frame)break;await delay(500);
 }
 assert(frame,'Two charts must render in the actual notebook');console.log('RENDERED');
 const chart=frame.locator('[data-kvickchart-chart]').first();
 assert.equal(await chart.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 const canvas=chart.locator('canvas');await canvas.click();await canvas.hover();
 const axis=chart.locator('[data-axis-id=x]').first();const before=await axis.innerHTML();
 await frame.page().mouse.wheel(0,-400);
 await expect(axis).not.toHaveJSProperty('innerHTML',before);
 // Switch the actual workbench theme; never inject colors into notebook output.
 await page.keyboard.press('Control+k');await page.keyboard.press('Control+t');
 await page.locator('.quick-input-list .monaco-list-row').filter({hasText:'Dark Modern'}).first().click();
 await expect(chart).toHaveCSS('background-color','rgb(31, 31, 31)',{timeout:15000});
 assert.equal(await frame.locator('[data-kvickchart-chart]').nth(1).evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 const preview=frame.locator('[data-kvickchart-preview]').first();await preview.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await preview.getByRole('status').filter({hasText:'Copied'}).waitFor({timeout:20000});
 await page.screenshot({path:resolve(output,'notebook-dark.png')});
 await page.keyboard.press('Control+s');await delay(1200);
 const saved=JSON.parse(await readFile(resolve(fixture,'main.ipynb'),'utf8'));assert.equal(saved.cells[0].outputs.filter(o=>o.data?.['text/html']).length,2);
 const report={versions,companionInstalled:false,actualNotebook:true,kernelExecuted:true,multipleCharts:true,zoom:true,zoomInput:'wheel',liveTheme:true,explicitThemePreserved:true,clipboardPngWrite:true,savedOutputs:true,softwareDiagnostic:true,fixture,profile};
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(report);
}catch(error){if(page){await writeFile(resolve(output,'body.txt'),await page.locator('body').innerText());for(const p of browser?.contexts()[0]?.pages()||[])for(const f of p.frames())try{if(await f.locator('[data-kvickchart-preview]').count())await writeFile(resolve(output,'output.txt'),await f.locator('body').innerText());}catch{}await page.screenshot({path:resolve(output,'failure.png')});}throw error;}
finally{app.kill('SIGTERM');if(browser)await browser.close();await log.close();}
