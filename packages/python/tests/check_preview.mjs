// Real browser clipboard image + theme updates, with the packaged worker renderer.
import {chromium} from '@playwright/test';
import {spawnSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {settled} from './settled.mjs';
const root=resolve(import.meta.dirname,'../../..');
const output=resolve(root,'output/python-native/preview');await mkdir(output,{recursive:true});
const python=process.env.KVICKCHART_PYTHON || resolve(root,'examples/python/.venv/bin/python');
const fixture=spawnSync(python,['-c',`import kvickchart as kc
import json
class Data(kc.Schema):
    time: kc.Column[float]
    value: kc.Column[float]
c=kc.Chart(data={'time':[0.,1.,2.,3.],'value':[1.,4.,2.,3.]},schema=Data,title='Clipboard labels',height=440,interaction={'pinning':True})
c=c.add_series(type='line',x=c.columns.time,y=c.columns.value,label='Signal',color='#2563eb')
c=c.add_series(type='scatter',x=c.columns.time,y=c.columns.value,label='Samples',color='#db2777')
print(c._repr_html_())
print('<script>window.previewPayload='+json.dumps(c._payload())+'</script>')
c=c.with_options(theme={'background':'#ffffff'})
print(c._repr_html_())
c=c.with_options(theme={'background':'#00000000'})
print('<script>window.clearPayload='+json.dumps(c._payload())+'</script>')
`],{cwd:root,maxBuffer:30_000_000,encoding:'utf8'});
if(fixture.status!==0)throw new Error(fixture.stderr);
const html=fixture.stdout;
const browser=await chromium.launch({channel:'chromium',args:['--enable-gpu']});
try{
 const context=await browser.newContext({permissions:['clipboard-read','clipboard-write'],viewport:{width:1000,height:1050},deviceScaleFactor:1});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{
  window.workerMessages={};window.liveWorkers=0;
  const Base=window.Worker;
  window.Worker=class extends Base {
   constructor(...args){super(...args);window.liveWorkers++;}
   terminate(){window.liveWorkers--;super.terminate();}
   postMessage(message,...rest){
    window.workerMessages[message.type]=(window.workerMessages[message.type]||0)+1;
    if(window.failNextInitialize && message.type==='initialize'){
     window.failNextInitialize=false;
     queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{id:message.id,result:{status:'error',error:{code:'wasm_load_failed',message:'GPU initialization unavailable'}}}})));
    }else if(window.failNextRender && message.type==='render'){
     window.failNextRender=false;
     queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{id:message.id,result:{status:'error',error:{code:'render_failed',message:'GPU frame unavailable'}}}})));
    }else super.postMessage(message,...rest);
   }
  };
 });
 await page.route('http://localhost:19239/**' ,r=>r.fulfill({contentType:'text/html',body:`<html><head><meta charset="utf-8"><style>body{margin:0;--vscode-editor-background:#fff;--vscode-editor-foreground:#222}</style></head><body>${html}</body></html>`}));
 await page.goto('http://localhost:19239/');
 const chart=page.locator('[data-kvickchart-chart]').first();
 await page.locator('[data-status="rendered"]').first().waitFor({timeout:30000});
 await page.locator('[data-status="rendered"]').nth(1).waitFor({timeout:30000});
 await page.evaluate(()=>{
  const host=document.createElement('div');host.id='shadow-notebook';document.body.append(host);
  const scope=host.attachShadow({mode:'open'});const element=document.createElement('div');scope.append(element);
  window.KvickChartViewer.mount(element,window.previewPayload);
 });
 const shadow=page.locator('#shadow-notebook [data-kvickchart-chart]');
 await shadow.locator('canvas').waitFor();
 const canvas=chart.locator('canvas');await canvas.click();
 let before=await settled(canvas);
 await page.mouse.wheel(0,-250);before=await settled(canvas,before,'Wheel zoom changes GPU pixels');
 const text=await chart.innerText();
 await page.evaluate(()=>{document.body.style.setProperty('--vscode-editor-background','#1e1f22');document.body.style.setProperty('--vscode-editor-foreground','#d4d4d4');});
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-kvickchart-chart]')).backgroundColor==='rgb(30, 31, 34)');
 await settled(canvas,before,'Theme changes GPU pixels');
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#shadow-notebook').shadowRoot.querySelector('[data-kvickchart-chart]')).backgroundColor==='rgb(30, 31, 34)');
 assert.equal(await chart.innerText(),text,'Theme changes preserve zoom/interaction state and labels');
 assert.equal(await page.locator('[data-kvickchart-chart]').nth(1).evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)','Explicit chart background wins');
 const preview=page.locator('[data-kvickchart-preview]').first();
 await preview.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await preview.getByRole('status').filter({hasText:'Copied'}).waitFor({timeout:20000});
 const image=await page.evaluate(async()=>{
  const item=(await navigator.clipboard.read()).find(i=>i.types.includes('image/png'));
  if(!item)throw new Error('No PNG on clipboard');
  const blob=await item.getType('image/png');const bitmap=await createImageBitmap(blob);
  const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let blue=0,titleInk=0,axisInk=0;
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
   const i=(y*canvas.width+x)*4,r=data[i],g=data[i+1],b=data[i+2];
   if(b>150&&b>r*1.7&&b>g*1.3)blue++;
   if(y<27&&x<200&&r>100&&g>100&&b>100)titleInk++;
   if(y>canvas.height-30&&r>100&&g>100&&b>100)axisInk++;
  }
  return {width:canvas.width,height:canvas.height,corner:[...data.slice(0,4)],blue,titleInk,axisInk,png:canvas.toDataURL('image/png').split(',')[1]};
 });
 assert.equal(image.width,1000);assert.equal(image.height,440);
 assert.deepEqual(image.corner,[30,31,34,255]);
 assert(image.blue>200,'PNG must contain GPU marks, not only DOM text');
 assert(image.titleInk>20&&image.axisInk>20,'PNG must include title and axis labels');
 await preview.getByRole('button',{name:'Copy PNG',exact:true}).evaluate(element=>element.addEventListener('click',()=>{window.failNextRender=true;},{once:true,capture:true}));
 await preview.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await preview.getByRole('status').filter({hasText:'Could not copy PNG:'}).waitFor();
 assert.equal(await page.evaluate(()=>window.failNextRender),false,'The injected render failure must be consumed');
 await preview.getByRole('button',{name:'Copy PNG',exact:true}).click();
 await preview.getByRole('status').filter({hasText:'Copied'}).waitFor({timeout:20000});
 // Keyboard, pointer and touch input against the real WASM renderer.
 await canvas.focus();await canvas.press('Enter');
 assert.equal(await canvas.getAttribute('data-exploring'),'true');
 before=await settled(canvas);
 await canvas.press('Equal');await settled(canvas,before,'Keyboard zoom changes GPU pixels');
 await canvas.press('ArrowRight');
 await chart.getByRole('tooltip').waitFor({state:'visible'});
 assert.match(await chart.getByRole('tooltip').innerText(),/Signal|Samples/);
 // A pin ends when its reading disappears, so the pointer can inspect again.
 const bounds=await canvas.boundingBox();
 await canvas.press('p');await canvas.press('Equal');
 await chart.getByRole('tooltip').waitFor({state:'hidden'});
 await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
 await chart.getByRole('tooltip').waitFor({state:'visible'});
 await canvas.press('Escape');
 assert.equal(await canvas.getAttribute('data-exploring'),'false');
 await chart.getByRole('tooltip').waitFor({state:'hidden'});
 // Escape also ends a reading that is still on its way.
 await canvas.evaluate(element=>{for(const key of ['Enter','ArrowRight','Escape'])element.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));});
 await page.waitForTimeout(250);
 assert.equal(await chart.getByRole('tooltip').isVisible(),false,'Escape cancels a pending reading');
 before=await settled(canvas);
 await page.mouse.move(bounds.x+350,bounds.y+200);await page.mouse.down();
 await page.mouse.move(bounds.x+440,bounds.y+200,{steps:8});await page.mouse.up();
 before=await settled(canvas,before,'Pointer drag pans GPU output');
 await page.keyboard.down('Shift');await page.mouse.move(bounds.x+250,bounds.y+120);await page.mouse.down();
 await page.mouse.move(bounds.x+650,bounds.y+290,{steps:5});await page.mouse.up();await page.keyboard.up('Shift');
 before=await settled(canvas,before,'Shift drag zooms a rectangle');
 await canvas.dblclick({position:{x:400,y:200}});
 before=await settled(canvas,before,'Double click resets domains');
 const cdp=await context.newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:300,y:240},{id:2,x:600,y:240}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:220,y:240},{id:2,x:680,y:240}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await settled(canvas,before,'Two-finger pinch changes GPU output');
 // A finger cannot hover, so a tap shows the values and the next touch elsewhere takes them away.
 for (const [x,y,state] of [[bounds.x+350,bounds.y+200,'visible'],[bounds.x+200,bounds.y+bounds.height+20,'hidden']]) {
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await chart.getByRole('tooltip').waitFor({state});
 }
 await cdp.detach();
 // No render loop may continue while the chart is idle.
 const idle=await page.evaluate(()=>JSON.stringify(window.workerMessages));
 await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>JSON.stringify(window.workerMessages)),idle);
 await page.setViewportSize({width:860,height:1050});
 await page.waitForFunction(()=>document.querySelector('[data-kvickchart-chart] canvas').getBoundingClientRect().width===860);
 await page.waitForTimeout(400);
 assert.equal((await canvas.boundingBox()).width,860);
 assert.equal(await page.evaluate(()=>window.liveWorkers),3);
 await page.evaluate(()=>document.querySelector('#shadow-notebook').shadowRoot.replaceChildren());
 await page.waitForFunction(()=>window.liveWorkers===2);
 // Reusing a mount point must replace its worker; explicit disposal also works.
 await page.evaluate(()=>{
  const scope=document.createElement('div');scope.id='remount';document.body.append(scope);
  window.KvickChartViewer.mount(scope,window.previewPayload);
 });
 await page.locator('#remount [data-status="rendered"]').waitFor();
 await page.evaluate(()=>{window.remounted=window.KvickChartViewer.mount(document.querySelector('#remount'),window.previewPayload);});
 await page.locator('#remount [data-status="rendered"]').waitFor();
 assert.equal(await page.evaluate(()=>window.liveWorkers),3);
 await page.evaluate(()=>{window.remounted.dispose();document.querySelector('#remount').remove();});
 await page.waitForFunction(()=>window.liveWorkers===2);
 await page.evaluate(()=>{
  const scope=document.createElement('div');scope.id='failed-start';document.body.append(scope);
  window.failNextInitialize=true;
  window.failedStart=window.KvickChartViewer.mount(scope,window.previewPayload);
 });
 await page.locator('#failed-start [role="alert"]').filter({hasText:'GPU initialization unavailable'}).waitFor();
 const initializations=await page.evaluate(()=>window.workerMessages.initialize);
 await page.locator('#failed-start').evaluate(e=>e.style.width='700px');
 await page.waitForTimeout(300);
 assert.equal(await page.evaluate(()=>window.workerMessages.initialize),initializations,'Resize must not transfer an already transferred canvas again');
 assert.match(await page.locator('#failed-start [role="alert"]').innerText(),/GPU initialization unavailable/);
 await page.evaluate(()=>{window.failedStart.dispose();document.querySelector('#failed-start').remove();});
 await page.waitForFunction(()=>window.liveWorkers===2);
 const clear=await page.evaluate(()=>{
  const scope=document.createElement('div');document.body.append(scope);
  const mounted=window.KvickChartViewer.mount(scope,window.clearPayload);
  const chart=scope.querySelector('[data-kvickchart-chart]'),style=getComputedStyle(chart);
  const colors=[style.color,style.backgroundColor,getComputedStyle(chart.querySelector('[role=tooltip]')).backgroundColor];
  mounted.dispose();scope.remove();
  return colors;
 });
 assert.deepEqual(clear,['rgb(212, 212, 212)','rgba(0, 0, 0, 0)','rgb(30, 31, 34)'],'A see-through background uses the colors of the page');
 await writeFile(resolve(output,'copied.png'),Buffer.from(image.png,'base64'));delete image.png;
 assert.deepEqual(errors,[]);
 console.log('PASS: Python viewer input, themes, PNG copy, failures and disposal',image);
}finally{await browser.close();}
