import type {KvickChartCoreInstance, KvickRendererBridge, RendererAxisDomainProposalRequest,
  RendererAxisNavigationTarget, RendererPickResult, RendererNavigatePickRequest, ChangeSource} from '@kvickchart/core';
import type {Interaction} from './data';

type Point = {x:number;y:number};
type Options = {
  canvas: HTMLCanvasElement;figure: HTMLElement;selection: HTMLElement;
  chart: KvickChartCoreInstance<Record<string,unknown>>;renderer: KvickRendererBridge;interaction: Interaction;
  enqueue: (key:string,task:()=>Promise<void>)=>void;paint: (force?:boolean)=>Promise<void>;
  showHover: (hover:RendererPickResult,keyboard?:boolean)=>void;isReady: ()=>boolean;
};

/** DOM events forward pixels to WASM; no JavaScript scale inversion or picking. */
export function connectInput({canvas,figure,selection,chart,renderer,interaction,enqueue,paint,showHover,isReady}: Options): ()=>void {
  const abort=new AbortController(), signal=abort.signal;
  const pointers=new Map<number,Point>();
  let drag: {id:number;interactionId:number;start:Point;box:boolean;target?:RendererAxisNavigationTarget}|undefined;
  let pinch: {id:number;start:Point;distance:number}|undefined;
  /** A finger that may only tap. */
  let touched: {id:number;start:Point}|undefined;
  let exploring=false,pinned=false,hoverRevision=0,gestureId=0,generation=0,cancels=0;
  let current: RendererPickResult={active:false};
  const wheels=new Map<string,{deltaY:number;point:Point;mode:Interaction['wheelZoomMode'];target?:RendererAxisNavigationTarget}>();
  const point=(event:MouseEvent|PointerEvent):Point=>{const rect=canvas.getBoundingClientRect();return {x:event.clientX-rect.left,y:event.clientY-rect.top};};
  const target=(event:Event)=>{
    const lane=event.target instanceof Element?event.target.closest<HTMLElement>('[data-axis-id]'):null;
    return lane?{axisId:lane.dataset.axisId!,paneId:lane.dataset.paneId!}:undefined;
  };
  const accepted=(event:Event)=>event.target===canvas||Boolean(target(event));
  function hideHover() {hoverRevision++;pinned=false;current={active:false};showHover(current);}
  async function proposal(request:RendererAxisDomainProposalRequest,source:ChangeSource) {
    if (!isReady()) return;
    hideHover();
    const revision=generation;
    const result=await renderer.axisDomainProposal(request);
    if (!isReady()||revision!==generation) return;
    if (result.status==='error') throw new Error(result.error.message);
    if (!result.value.active) return;
    const axes=result.value.axes;
    const committed=await chart.batch(tx=>{
      for (const axis of axes) {
        if (axis.next.source==='fixed') tx.setAxisDomain(axis.axisId,axis.next.domain);
        else tx.followAxisData(axis.axisId);
      }
    },source);
    if (committed.status==='failed') throw new Error(String(committed.error));
    await paint();
  }
  function queueProposal(key:string,request:RendererAxisDomainProposalRequest,source:ChangeSource) {
    const revision=generation;
    enqueue(key,async()=>{if(revision===generation) await proposal(request,source);});
  }
  function zoom(deltaY:number,p:Point,mode:Interaction['wheelZoomMode'],axis?:RendererAxisNavigationTarget) {
    const key=`wheel:${axis?.paneId ?? ''}:${axis?.axisId ?? ''}:${mode ?? 'x'}`;
    wheels.set(key,{deltaY:(wheels.get(key)?.deltaY ?? 0)+deltaY,point:p,mode,target:axis});
    enqueue(key,async()=>{
      const pending=wheels.get(key);
      wheels.delete(key);
      if (!pending) return;
      const basis=Object.fromEntries(Object.entries(chart.resolvedAtoms.axisDomains.get()).map(([id,axis])=>[id,axis.domain]));
      await proposal({type:'wheel',...pending.point,deltaY:pending.deltaY,deltaMode:0,mode:pending.mode ?? 'x',basis,target:pending.target,preview:true},'wheel');
    });
  }
  figure.addEventListener('wheel',event=>{
    const wheel=event as WheelEvent;
    if (!accepted(event)||!isReady()||interaction.wheelZoom===false) return;
    // A focused notebook canvas can live in a shadow root.
    if ((interaction.wheelZoom ?? 'focused')==='focused'&&!canvas.matches(':focus')&&!target(event)) return;
    wheel.preventDefault();
    zoom(wheel.deltaY*(wheel.deltaMode===1?16:wheel.deltaMode===2?800:1),point(wheel),interaction.wheelZoomMode,target(event));
  },{passive:false,signal});
  function hover(p:Point) {
    const revision=++hoverRevision;
    enqueue('hover',async()=>{
      if (!isReady()||pinned||revision!==hoverRevision) return;
      const result=await renderer.pick({...p,mode:interaction.hoverMode ?? 'auto'});
      if (!isReady()||pinned||revision!==hoverRevision) return;
      if (result.status==='error') throw new Error(result.error.message);
      current=result.value;showHover(current);
    });
  }
  function touchPair() {
    const [a,b]=[...pointers.values()];
    return {center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  figure.addEventListener('pointerdown',event=>{
    const e=event as PointerEvent;
    if (!accepted(e)||e.button!==0||!isReady()) return;
    canvas.focus({preventScroll:true});cancels++;
    const p=point(e);pointers.set(e.pointerId,p);
    touched=e.pointerType==='touch'&&pointers.size===1&&!target(e)?{id:e.pointerId,start:p}:undefined;
    if (e.pointerType==='touch' && pointers.size===2) {
      const pair=touchPair();pinch={id:performance.now(),start:pair.center,distance:pair.distance};drag=undefined;
    } else if (interaction.dragPan!==false||e.shiftKey||target(e)) drag={id:e.pointerId,interactionId:++gestureId,start:p,box:e.shiftKey,target:target(e)};
    if (drag||pinch) {canvas.setPointerCapture(e.pointerId);hideHover();}
  },{signal});
  figure.addEventListener('pointermove',event=>{
    const e=event as PointerEvent,p=point(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId,p);
    if (pinch&&pointers.size>=2) {
      const pair=touchPair(),basis=pinch;
      if (pair.distance>0) queueProposal('pan',{type:'pinch',interactionId:basis.id,startX:basis.start.x,startY:basis.start.y,...pair.center,scale:basis.distance/pair.distance,mode:interaction.wheelZoomMode ?? 'xy',preview:true},'drag');
    } else if (drag&&drag.id===e.pointerId) {
      if (drag.box) {
        selection.hidden=false;
        Object.assign(selection.style,{left:`${Math.min(p.x,drag.start.x)}px`,top:`${Math.min(p.y,drag.start.y)}px`,width:`${Math.abs(p.x-drag.start.x)}px`,height:`${Math.abs(p.y-drag.start.y)}px`});
      } else {
        const basis=drag;
        // A finger never stays on one pixel.
        if (Math.hypot(p.x-basis.start.x,p.y-basis.start.y)>=(e.pointerType==='touch'?8:3)) queueProposal('pan',{type:'pan',interactionId:basis.interactionId,startX:basis.start.x,startY:basis.start.y,...p,mode:interaction.dragPanMode ?? 'x',target:basis.target,preview:true},'drag');
      }
    } else if (e.target===canvas&&!pinned) hover(p);
  },{signal});
  function release(e:PointerEvent,cancelled=false) {
    if (cancelled) {generation++;enqueue('paint',()=>paint(true));}
    if (drag?.id===e.pointerId&&drag.box&&!cancelled) {
      const basis=drag,p=point(e);
      if (Math.hypot(p.x-basis.start.x,p.y-basis.start.y)>=3) queueProposal('pan',{type:'select',startX:basis.start.x,startY:basis.start.y,...p,mode:'xy'},'drag');
    }
    pointers.delete(e.pointerId);drag=undefined;pinch=undefined;selection.hidden=true;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }
  figure.addEventListener('pointerup',event=>{
    const e=event as PointerEvent,p=point(e);
    const tapped=touched?.id===e.pointerId&&Math.hypot(p.x-touched.start.x,p.y-touched.start.y)<8;
    release(e);
    // A tap shows the values, which a finger cannot get by hovering. The next touch takes them away.
    if (tapped) {hideHover();hover(p);}
  },{signal});
  document.addEventListener('pointerdown',e=>{if (e.pointerType==='touch'&&!pinned&&!e.composedPath().includes(figure)) hideHover();},{signal});
  figure.addEventListener('pointercancel',e=>release(e as PointerEvent,true),{signal});
  canvas.addEventListener('lostpointercapture',e=>{pointers.delete(e.pointerId);drag=undefined;pinch=undefined;selection.hidden=true;},{signal});
  canvas.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch'&&!pinned&&!drag&&!pinch) hideHover();},{signal});
  figure.addEventListener('dblclick',event=>{
    if (!accepted(event)) return;
    const p=point(event as MouseEvent),axis=target(event);
    queueProposal('reset',{type:'reset',...p,mode:'xy',target:axis},'doubleClick');
  },{signal});
  canvas.addEventListener('keydown',event=>{
    if (event.key==='Enter') {exploring=true;canvas.dataset.exploring='true';event.preventDefault();return;}
    if (event.key==='Escape') {generation++;cancels++;wheels.clear();enqueue('paint',()=>paint(true));exploring=false;drag=undefined;pinch=undefined;selection.hidden=true;canvas.dataset.exploring='false';hideHover();return;}
    if (!exploring) return;
    const rect=chart.resolvedAtoms.renderInput!.get()?.plotRects[0];
    if (!rect) return;
    const center={x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    const key=event.key;
    if (['=','+','-','_'].includes(key)) {event.preventDefault();zoom(key==='-'||key==='_'?120:-120,center,event.shiftKey?'xy':'x');}
    else if (key==='Home'&&!event.ctrlKey) {event.preventDefault();queueProposal('reset',{type:'reset',...center,mode:'xy'},'keyboard');}
    else if (interaction.pinning&&key.toLowerCase()==='p') {event.preventDefault();pinned=!pinned&&current.active;}
    else if ((event.ctrlKey||event.metaKey)&&key.startsWith('Arrow')) {
      event.preventDefault();const dx=key==='ArrowLeft'?48:key==='ArrowRight'?-48:0,dy=key==='ArrowUp'?48:key==='ArrowDown'?-48:0;
      queueProposal('pan',{type:'pan',interactionId:performance.now(),startX:center.x,startY:center.y,x:center.x+dx,y:center.y+dy,mode:event.shiftKey?'xy':dx?'x':'y'},'keyboard');
    } else {
      const directions: Record<string,RendererNavigatePickRequest['direction']>={ArrowLeft:'previous-x',ArrowRight:'next-x',ArrowUp:'previous-series',ArrowDown:'next-series',PageUp:'previous-x',PageDown:'next-x',End:'last'};
      const direction=directions[key];
      if (!direction) return;
      event.preventDefault();hoverRevision++;
      const started=cancels;
      enqueue('hover',async()=>{
        if (!isReady()||started!==cancels) return;
        const item=current.active?current.items[0]:undefined;
        const result=await renderer.navigatePick({paneId:rect.paneId,current:item?{seriesId:item.seriesId,index:item.index}:undefined,direction,step:key.startsWith('Page')?10:1});
        if (result.status==='error') throw new Error(result.error.message);
        if (isReady()&&started===cancels) {current=result.value;pinned&&=current.active;showHover(current,true);}
      });
    }
  },{signal});
  return ()=>{abort.abort();hoverRevision++;generation++;pointers.clear();wheels.clear();};
}
