// Execute Python-produced HTML with the actual worker/WASM, not a fake renderer.
import {chromium} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {settled} from './settled.mjs';
const root=resolve(import.meta.dirname,'../../..');
const directory=resolve(root,'output/python-native/composition');
const manifest=JSON.parse(await readFile(resolve(directory,'manifest.json'),'utf8'));
/** How many pixels of the background show between the first two cells of a row. */
async function gap(page) {
 const plot=await page.locator('[data-pane]').boundingBox();
 const shot=(await page.screenshot({clip:{x:plot.x+plot.width/2-4,y:Math.round(plot.y+plot.height/8),width:8,height:1}})).toString('base64');
 return page.evaluate(async shot=>{
  const image=await createImageBitmap(await (await fetch('data:image/png;base64,'+shot)).blob());
  const context=new OffscreenCanvas(image.width,1).getContext('2d');context.drawImage(image,0,0);
  const {data}=context.getImageData(0,0,image.width,1);
  return [...Array(image.width).keys()].filter(i=>data[4*i]>240).length;
 },shot);
}
const browser=await chromium.launch({channel:'chromium',args:['--enable-gpu']});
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
  if(['pie','radial','radar'].includes(item.name)) {
   // Round charts have no axes: a legend names their parts, or names stand at the corners.
   assert.equal(await page.locator('.kvick-axis-ticks:not(.kvick-radar-labels), .kvick-axis-label').count(),0,item.name+' has no axes');
   const names=page.locator(item.name==='radar' ? '.kvick-radar-labels .kvick-axis-tick-label' : '.kvick-legend .kvick-legend-label');
   assert.deepEqual(await names.allTextContents(),['A','B','C'],item.name+' names its parts');
   if(item.name==='radar') {
    const [a,b,c]=await names.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y};}));
    assert(c.x<a.x && a.x<b.x && a.y<b.y && Math.abs(b.y-c.y)<1,'the first name of a radar is on top, and the others follow clockwise');
   } else {
    const colors=await page.locator('.kvick-legend-item > span:first-child').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor));
    assert.equal(new Set(colors).size,3,item.name+' has a color for each name');
   }
  }
  const beyond=await page.locator('[data-kvickchart-chart]').evaluate(chart=>{
   const {left,right}=chart.getBoundingClientRect();
   return [...chart.querySelectorAll('.kvick-axis-tick-label')].filter(label=>{const box=label.getBoundingClientRect();return box.left<left||box.right>right;}).map(label=>label.textContent);
  });
  assert.deepEqual(beyond,[],item.name+' has its numbers and dates inside of the chart');
  if(item.name==='dark') {
   // The page is light, and its light lines would glare on the dark background of the chart.
   const {grid,axisLine}=input.definition.theme;
   for(const {color} of [grid,axisLine])assert(Math.max(...color.slice(0,3))<.15,'the grid fits the background of the chart');
  }
  const canvas=page.locator('canvas');
  if(item.name==='heatmap') {
   // The cells meet exactly between two pixels here. They still have a gap, as in an exported picture,
   // also where a computer without a graphics card rounds differently.
   assert.equal(await gap(page),1,'one pixel between the cells of a heatmap');
   const software=await chromium.launch({channel:'chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
   const plain=await software.newPage({viewport:{width:1100,height:750}});
   await plain.route('http://composition.test/**',route=>route.fulfill({contentType:'text/html',body:'<div id="output">'+html+'</div>'}));
   await plain.goto('http://composition.test/');
   await plain.locator('[data-status="rendered"]').waitFor({timeout:30000});
   assert.equal(await gap(plain),1,'one pixel between the cells of a heatmap without a graphics card');
   await software.close();
  }
  await canvas.screenshot({path:resolve(directory,item.name+'.png')});
  if(item.name==='mixed-panes'){
   assert.equal(await page.getByRole('button',{name:'trend',exact:true}).getAttribute('aria-pressed'),'true');
   await page.getByRole('button',{name:'trend',exact:true}).click();
   await page.getByRole('button',{name:'trend',exact:true,pressed:false}).waitFor();
   await canvas.click({position:{x:400,y:160}});const before=await settled(canvas);const count=await page.evaluate(()=>window.inputs.length);
   await page.mouse.wheel(0,-350);await settled(canvas,before,'composed chart zoom changes pixels');
   const synchronization=await page.evaluate(count=>window.inputs.slice(count).flatMap(input=>input.sync),count);
   assert(!synchronization.includes('replace') && !synchronization.includes('append'),'zoom must not upload source columns again');
  }
  assert.deepEqual(errors,[],item.name+' runtime errors');
  assert.equal(await page.evaluate(()=>window.liveWorkers),1);
  await page.evaluate(()=>document.getElementById('output').remove());
  await page.waitForFunction(()=>window.liveWorkers===0);
  await page.close();
 }
 console.log('PASS: rendered',manifest.map(item=>item.name).join(', '));
}finally{await browser.close();}
