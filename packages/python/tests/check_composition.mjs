// Execute Python-produced HTML with the actual worker/WASM, not a fake renderer.
import {chromium} from '@playwright/test';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'../../..');
const directory=resolve(root,'output/python-native/composition');
const manifest=JSON.parse(await readFile(resolve(directory,'manifest.json'),'utf8'));
const browser=await chromium.launch({channel:'chromium',args:['--enable-gpu']});
const results=[];
try{
 for(const item of manifest){
  const page=await browser.newPage({viewport:{width:1100,height:750}});
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(()=>{
   window.inputs=[];window.liveWorkers=0;const Base=window.Worker;
   window.Worker=class extends Base{
    constructor(...args){super(...args);window.liveWorkers++;}
    postMessage(message,...args){if(message.type==='setRenderInput' && window.inputs.length<64)window.inputs.push({definition:message.payload.definition,plotRects:message.payload.plotRects,fields:[...message.payload.data.fields.keys()],sync:[...message.payload.data.fields.values()].filter(f=>f.kind==='numeric').map(f=>f.sync)});return super.postMessage(message,...args);}
    terminate(){window.liveWorkers--;super.terminate();}
   };
  });
  const html=await readFile(resolve(directory,item.name+'.html'),'utf8');
  await page.route('http://composition.test/**',route=>route.fulfill({contentType:'text/html',body:'<div id="output">'+html+'</div>'}));
  await page.goto('http://composition.test/');
  await page.locator('[data-status="rendered"]').waitFor({timeout:30000}).catch(async error=>{throw new Error(item.name+': '+await page.locator('body').innerText()+' / '+error);});
  assert.equal(await page.locator('[role="alert"]').count(),0,item.name+' must not hide a renderer error');
  await page.waitForFunction(()=>window.inputs.some(input=>input.plotRects.length>0));
  const input=await page.evaluate(()=>window.inputs.findLast(input=>input.plotRects.length>0));
  assert.deepEqual(input.definition.series.map(s=>s.type),item.types,item.name+' series must reach the worker');
  assert.deepEqual(input.plotRects.map(p=>p.paneId).sort(),[...item.panes].sort(),item.name+' measured panes');
  for(const rect of input.plotRects)assert(rect.width>10 && rect.height>10,item.name+' has usable plot space');
  if(item.name==='polar-bar') {
    await page.locator('.kvick-axis-ticks[data-polar]').first().waitFor();
    assert.equal(await page.locator('.kvick-axis-ticks[data-polar]').count(),2);
    const ticks=await page.locator('.kvick-axis-ticks[data-polar] .kvick-axis-tick-label').evaluateAll(nodes=>nodes.map(n=>({left:parseFloat(n.style.left),top:parseFloat(n.style.top)})));
    assert(ticks.length>=8 && ticks.every(t=>Number.isFinite(t.left)&&Number.isFinite(t.top)),'polar labels use two-dimensional native positions');
  }
  const canvas=page.locator('canvas');
  await canvas.screenshot({path:resolve(directory,item.name+'.png')});
  if(item.name==='mixed-panes'){
   assert.equal(await page.getByRole('button',{name:'trend',exact:true}).getAttribute('aria-pressed'),'true');
   await page.getByRole('button',{name:'trend',exact:true}).click();
   await page.waitForTimeout(300);
   assert.equal(await page.getByRole('button',{name:'trend',exact:true}).getAttribute('aria-pressed'),'false');
   await canvas.click({position:{x:400,y:160}});const count=await page.evaluate(()=>window.inputs.length);const before=await canvas.screenshot();await page.mouse.wheel(0,-350);await page.waitForTimeout(800);assert(!before.equals(await canvas.screenshot()),'composed chart zoom changes pixels');
   const synchronization=await page.evaluate(count=>window.inputs.slice(count).flatMap(input=>input.sync),count);
   assert(!synchronization.includes('replace') && !synchronization.includes('append'),'zoom must not upload source columns again');
  }
  assert.deepEqual(errors,[],item.name+' runtime errors');
  assert.equal(await page.evaluate(()=>window.liveWorkers),1);
  await page.evaluate(()=>document.getElementById('output').remove());
  await page.waitForFunction(()=>window.liveWorkers===0);
  results.push({name:item.name,types:item.types,rendered:true,workerDefinition:true,panes:item.panes,disposed:true});
  await page.close();
 }
 console.log(JSON.stringify(results,null,2));
 await writeFile(resolve(directory,'report.json'),JSON.stringify(results,null,2));
}finally{await browser.close();}
