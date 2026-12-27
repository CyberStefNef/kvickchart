// Actual stock VS Code notebook UI; no KvickChart companion installed.
import {expect} from '@playwright/test';
import {mkdtemp,mkdir,writeFile,readFile,readdir,symlink} from 'node:fs/promises';
import {tmpdir,homedir} from 'node:os';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chartFrame,command,createProfile,interpreter,launchEditor,rows,useDarkTheme} from './editor.mjs';
const root=resolve(import.meta.dirname,'../../..');
const output=resolve(root,'output/python-native/vscode-notebook');await mkdir(output,{recursive:true});
const fixture=await mkdtemp(resolve(tmpdir(),'kvickchart-notebook-'));
const extensions=await mkdtemp(resolve(tmpdir(),'kvickchart-notebook-extensions-'));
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
const {profile,env}=await createProfile({'workbench.editorAssociations':{'*.ipynb':'jupyter-notebook'},'files.watcherExclude':{'**/.venv/**':true},'search.exclude':{'**/.venv':true},'workbench.colorTheme':'Default Light Modern','jupyter.askForKernelRestart':false});
delete env.WAYLAND_DISPLAY;
const {page,close}=await launchEditor({profile,env,software:true,logFile:resolve(output,'editor.log'),args:[`--extensions-dir=${extensions}`,fixture,resolve(fixture,'main.ipynb')]});
try{
 await page.locator('.notebook-editor').first().waitFor({timeout:60000});
 // The list of kernels fills while the Jupyter extension starts.
 await expect(async()=>{
  await command(page,'Notebook: Select Notebook Kernel');
  for(let step=0;step<4;step++){
   const row=rows(page).filter({hasText:/\.venv|Python Environments|Select Another Kernel/}).first();
   const name=await row.innerText({timeout:10000});
   await row.click({timeout:2000});
   if(name.includes('.venv'))return;
  }
  throw new Error('No .venv kernel');
 }).toPass({timeout:90000});
 await page.locator('.kernel-label').filter({hasText:'.venv'}).waitFor({timeout:30000});
 await command(page,'Notebook: Run All');
 const frame=await chartFrame(page,2);
 const chart=frame.locator('[data-kvickchart-chart]').first();
 assert.equal(await chart.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 const canvas=chart.locator('canvas');await canvas.click();await canvas.hover();
 const axis=chart.locator('[data-axis-id=x]').first();const before=await axis.innerHTML();
 await frame.page().mouse.wheel(0,-400);
 await expect(axis).not.toHaveJSProperty('innerHTML',before);
 await useDarkTheme(page);
 await expect(chart).toHaveCSS('background-color','rgb(31, 31, 31)',{timeout:15000});
 assert.equal(await frame.locator('[data-kvickchart-chart]').nth(1).evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 const preview=frame.locator('[data-kvickchart-preview]').first();await preview.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await preview.getByRole('status').filter({hasText:'Copied'}).waitFor({timeout:20000});
 await page.screenshot({path:resolve(output,'notebook-dark.png')});
 await page.keyboard.press('Control+s');
 await expect(async()=>{
  const saved=JSON.parse(await readFile(resolve(fixture,'main.ipynb'),'utf8'));assert.equal(saved.cells[0].outputs.filter(o=>o.data?.['text/html']).length,2);
 }).toPass({timeout:10000});
 console.log('PASS: notebook charts, zoom, theme, PNG copy and saved outputs',{versions,fixture,profile});
}catch(error){
 await writeFile(resolve(output,'body.txt'),await page.locator('body').innerText());
 for(const p of page.context().pages())for(const f of p.frames())try{if(await f.locator('[data-kvickchart-preview]').count())await writeFile(resolve(output,'output.txt'),await f.locator('body').innerText());}catch{}
 await page.screenshot({path:resolve(output,'failure.png')});
 throw error;
}
finally{await close();}
