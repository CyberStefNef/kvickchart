import {createKvickChartCore, formatAxisTickValues, formatAxisDetailValue, categoryNames, coloredCategories, paletteColor,
  type RendererInput, type RendererPlotRect, type RendererPickResult,
  type RendererBridgeResult} from '@kvickchart/core';
import {createWorkerWasmRendererBridge} from '@kvickchart/wasm-renderer';
import workerSource from 'virtual:kvickchart-worker';
import {decode, type Payload} from './data';
import {observePreviewColors, backdrop, inkOn, lookFor, cssColor, copyChartPng} from './preview';
import {connectInput} from './input';

type Style = Partial<CSSStyleDeclaration>;
function node<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, style: Style = {}, text = '') {
  const element = document.createElement(tag);
  Object.assign(element.style,style);
  element.textContent = text;
  parent.append(element);
  return element;
}
function checked<T>(result: RendererBridgeResult<T>): T {
  if (result.status === 'error') throw new Error(result.error.message);
  return result.value;
}
/** The worker releases its own object URL once it has started. */
function startWorker() {
  return new Worker(URL.createObjectURL(new Blob([workerSource],{type:'text/javascript;charset=utf-8'})));
}
const mounted = new WeakMap<HTMLElement,()=>void>();
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Browser-native Python presentation. Chart semantics and drawing stay in core/WASM. */
export function mount(element: HTMLElement, payload: Payload) {
  mounted.get(element)?.();
  let dispose = () => {};
  try {
    if (payload.version !== 2) throw new Error('Unsupported Python chart version; update the package and IDE viewer together');
    const chart = createKvickChartCore({definition:payload.definition,data:decode(payload),initialState:payload.initialState ?? {}});
    const renderer = createWorkerWasmRendererBridge({createWorker:startWorker});
    const model = chart.model;
    const layout = payload.layout ?? {};
    // Round charts have no axes. A legend names slices and rings, and the names of a radar stand at its corners.
    const categories = coloredCategories(model.definition), slices = categories && categoryNames(categories);
    const showLegend = layout.legend ?? (model.definition.series.length > 1 || slices !== undefined);
    const header = (payload.title ? 30 : 8) + (showLegend ? 32 : 0);
    const gap = layout.gap ?? 20;
    const weights = model.paneOrder.map(id=>layout.paneWeights?.[id] ?? 1);
    if (weights.some(w=>!Number.isFinite(w)||w<=0) || !Number.isFinite(gap)||gap<0||gap>200) throw new Error('Invalid pane layout');
    const totalWeight = weights.reduce((a,b)=>a+b,0);
    let consumed = 0;
    const panes = model.definition.panes.map((pane,index)=>{
      const start = consumed/totalWeight, size = weights[index]/totalWeight;
      consumed += weights[index];
      const sides = {left:0,right:0,top:0,bottom:0}, labels = {left:false,right:false,top:false,bottom:false};
      for (const id of [...pane.xAxes,...pane.yAxes]) {const axis=model.axesById.get(id)!;sides[axis.side]++;labels[axis.side] ||= Boolean(axis.label);}
      const round = model.definition.series.find(s=>s.pane===pane.id&&['pie','radar','radial'].includes(s.type))?.type, edge = round && (round==='radar' ? 48 : 12);
      const margin = {...(edge!==undefined ? {left:edge,right:edge,top:edge,bottom:edge} : {left:16+sides.left*(64+(labels.left?24:0)),right:20+sides.right*(64+(labels.right?24:0)),top:12+sides.top*(28+(labels.top?24:0)),bottom:16+sides.bottom*(28+(labels.bottom?24:0))}),...layout.margin};
      if (Object.values(margin).some(v=>!Number.isFinite(v)||v<0||v>500)) throw new Error('Invalid pane margin');
      return {pane,start,size,index,margin,labels,round};
    });
    element.replaceChildren();
    const preview = node('div',element,{fontFamily:'var(--vscode-font-family, sans-serif)'});
    preview.dataset.kvickchartPreview = '';
    const controls = node('div',preview,{height:'32px',display:'flex',alignItems:'center',justifyContent:'flex-end',gap:'8px',padding:'0 8px',boxSizing:'border-box'});
    controls.dataset.kvickchartControls = '';
    const copyStatus = node('span',controls,{fontSize:'12px'});copyStatus.setAttribute('role','status');
    const copy = node('button',controls,{font:'inherit',fontSize:'12px',padding:'3px 8px',color:'inherit',background:'inherit',border:'1px solid var(--kc-border)',borderRadius:'6px',cursor:'pointer'},'Copy PNG');
    copy.type = 'button';copy.disabled = true;copy.title = 'Copy the current chart, including labels and legend, as PNG';
    const figure = node('div',preview,{position:'relative',width:'100%',height:`${payload.height}px`,background:'inherit',color:'inherit',fontFamily:'inherit'});
    figure.className='kvick-chart';figure.dataset.kvickchartChart = '';figure.dataset.status = 'loading';
    const canvas = node('canvas',figure,{position:'absolute',inset:'0',width:'100%',height:'100%',outlineOffset:'-2px',touchAction:'pan-y'});
    if (payload.interaction?.dragPanMode==='xy') canvas.style.touchAction='none';
    canvas.tabIndex = 0;canvas.setAttribute('role','application');canvas.setAttribute('aria-label',payload.title || 'KvickChart');
    canvas.setAttribute('aria-description','Press Enter to explore. Arrow keys inspect data; P pins the reading; plus and minus zoom; Control and arrows pan; Home resets; Escape exits. Drag to pan, Shift-drag to zoom a rectangle, double-click to reset.');
    if (payload.title) node('div',figure,{position:'absolute',left:'16px',top:'6px',fontSize:'14px',zIndex:'3'},payload.title);
    const legend = showLegend ? node('div',figure,{position:'absolute',top:payload.title?'32px':'4px',left:'16px',right:'16px',height:'26px',overflow:'auto',display:'flex',gap:'12px',zIndex:'2'}) : undefined;
    legend?.setAttribute('aria-label','Chart legend');if(legend) legend.className='kvick-legend';
    const plots = node('div',figure,{position:'absolute',inset:'0',pointerEvents:'none'});
    const axes = node('div',figure,{position:'absolute',inset:'0',pointerEvents:'none'});
    const tooltip = node('div',figure,{position:'absolute',padding:'8px 12px',background:'inherit',color:'inherit',border:'1px solid var(--kc-border)',borderRadius:'10px',boxShadow:'0 8px 24px rgb(0 0 0 / 12%)',fontSize:'12px',zIndex:'4',pointerEvents:'none',maxWidth:'80%',overflow:'hidden'});
    tooltip.setAttribute('role','tooltip');tooltip.hidden = true;
    const announcement = node('div',figure,{position:'absolute',width:'1px',height:'1px',overflow:'hidden',clipPath:'inset(50%)'});
    announcement.setAttribute('aria-live','polite');
    const alert = node('div',figure,{position:'absolute',left:'8px',top:'8px',zIndex:'5'});alert.hidden = true;
    const selection = node('div',figure,{position:'absolute',border:'1px solid currentColor',background:'color-mix(in srgb, currentColor 12%, transparent)',pointerEvents:'none'});selection.hidden=true;
    const abort = new AbortController();
    let disposed = false, initialized = false, initializationAttempted = false, surface: OffscreenCanvas | undefined;
    let width = 0, height = 0, scheduled = 0, running = false, ratio = 1;
    // Four times the pixels cost little until a chart has many rows.
    const dense = payload.columns.reduce((most,column)=>Math.max(most,column.length),0)*model.definition.series.length>20_000;
    let applied: RendererInput | undefined;
    const tasks = new Map<string,()=>Promise<void>>();
    const idleWaiters: (()=>void)[] = [];
    const cleanups: (()=>void)[] = [()=>abort.abort()];
    function fail(error: unknown) {
      if (disposed) return;
      alert.hidden=false;alert.setAttribute('role','alert');alert.textContent=`KvickChart: ${message(error)}`;
      figure.dataset.status='error';copy.disabled=true;
    }
    // At most one worker operation runs, with one pending task per kind. Pointer
    // and resize bursts replace pending work instead of growing a request queue.
    function enqueue(key: string, task: ()=>Promise<void>) {
      if (disposed) return;
      tasks.set(key,task);
      if (!running && !scheduled) scheduled=requestAnimationFrame(()=>{scheduled=0;void drain();});
    }
    async function drain() {
      running=true;
      try {
        while (!disposed && tasks.size) {
          const [key,task]=tasks.entries().next().value!;
          tasks.delete(key);
          try {await task();} catch(error) {fail(error);}
        }
      } finally {running=false;for(const resolve of idleWaiters.splice(0)) resolve();}
    }
    function idle() {return running||scheduled ? new Promise<void>(resolve=>idleWaiters.push(resolve)) : Promise.resolve();}
    dispose = () => {
      if (disposed) return;
      disposed=true;tasks.clear();cancelAnimationFrame(scheduled);
      if (mounted.get(element)===dispose) mounted.delete(element);
      for (const cleanup of cleanups) cleanup();
      renderer.destroy();for(const resolve of idleWaiters.splice(0)) resolve();
    };
    mounted.set(element,dispose);
    const swatches: HTMLElement[] = [];
    function updateLegend() {
      if (!legend) return;
      const palette=chart.resolvedAtoms.renderInput!.get()?.definition.theme?.palette;
      const [series]=model.definition.series, own=series.type==='pie'||series.type==='radial' ? series.colors : undefined;
      swatches.forEach((swatch,i)=>{swatch.style.background=cssColor(own?.length ? own[i%own.length] : paletteColor(i,palette));});
      const state=chart.store.state.seriesVisibility;
      for (const button of legend.querySelectorAll('button')) {
        const id=button.dataset.series!;
        button.setAttribute('aria-pressed',String(state[id]!==false));
        button.style.opacity=state[id]===false?'.4':'1';
        button.style.color=cssColor(chart.resolvedAtoms.seriesStyles.get()[id].color);
      }
    }
    if (legend && slices) {
      for (const {label} of slices.names) {
        const item=node('span',legend,{display:'inline-flex',alignItems:'center',gap:'6px',whiteSpace:'nowrap',fontSize:'12px'});item.className='kvick-legend-item';
        swatches.push(node('span',item,{width:'10px',height:'10px',borderRadius:'2px'}));
        node('span',item,{},label).className='kvick-legend-label';
      }
      if (slices.more) node('span',legend,{alignSelf:'center',whiteSpace:'nowrap',fontSize:'12px'},`and ${slices.more.toLocaleString('en-US')} more`);
    } else for (const series of model.definition.series) {
      if (!legend) break;
      const button=node('button',legend,{border:'0',background:'transparent',cursor:'pointer',whiteSpace:'nowrap'});button.className='kvick-legend-item';node('span',button,{},series.label ?? series.id).className='kvick-legend-label';
      button.type='button';button.dataset.series=series.id;
      button.addEventListener('click',()=>{void chart.setSeriesVisible(series.id,chart.store.state.seriesVisibility[series.id]===false,'legend');},{signal:abort.signal});
    }
    let axesKey='';
    async function drawAxes(input: RendererInput) {
      const key=JSON.stringify([input.axisDomains,input.plotRects,input.definition.series.filter(s=>s.type==='polar-bar')]);
      if (key===axesKey) return;
      const fragment=document.createElement('div');
      for (const {pane,labels,round} of panes) {
        const rect=input.plotRects.find(r=>r.paneId===pane.id);
        if (!rect) continue;
        for (const id of [...pane.xAxes,...pane.yAxes]) {
          const axis=model.axesById.get(id)!;
          const result=checked(await renderer.axisTicks({paneId:pane.id,axisId:id}));
          if (disposed) return;
          if (!result.active || round&&!result.ticks.length) continue;
          const sameSide=[...pane.xAxes,...pane.yAxes].filter(key=>model.axesById.get(key)!.side===axis.side);
          const index=sameSide.indexOf(id), horizontal=axis.dimension==='x', negative=axis.side==='left'||axis.side==='top';
          const tickLane=horizontal?28:64, labelLane=labels[axis.side]?24:0;
          const offset=index*(tickLane+labelLane);
          const group=node('div',fragment,{position:'absolute',inset:'0',pointerEvents:'none'});
          group.className=`kvick-axis-ticks${round ? ' kvick-radar-labels' : ''}`;group.dataset.axisId=id;group.dataset.paneId=pane.id;group.dataset.side=axis.side;if(result.ticks.some(t=>t.polar))group.dataset.polar='';
          const texts=formatAxisTickValues(result.ticks.map(t=>t.value),axis,{domain:input.axisDomains[id]?.domain});
          result.ticks.forEach((tick,i)=>{
            // Names stand outside of the corners of a radar, and end before the chart does.
            const beside=round ? tick.x-rect.x-rect.width/2 : 0, middle=Math.abs(beside)<1;
            const corner=round ? {maxWidth:middle ? `min(${2*tick.x}px,200% - ${2*tick.x}px)` : beside>0 ? `calc(100% - ${tick.x}px)` : `${tick.x}px`,overflow:'hidden',textOverflow:'ellipsis'} : {};
            const x=tick.polar?tick.x:horizontal?tick.x:negative?rect.x-8-offset:rect.x+rect.width+8+offset;
            const y=tick.polar?tick.y:!horizontal?tick.y:negative?rect.y-8-offset:rect.y+rect.height+8+offset;
            // Text at the ends of a plot stays above it, as in React. The name of a category belongs to its middle.
            const along=axis.type==='category'?'-50%':tick.x-rect.x<24?'0':rect.x+rect.width-tick.x<48?'-100%':'-50%';
            const label=node('span',group,{position:'absolute',left:`${x}px`,top:`${y}px`,fontSize:'11px',whiteSpace:'nowrap',pointerEvents:tick.polar?'none':'auto',...corner,transform:tick.polar?`translate(${middle ? '-50%' : beside>0 ? '0' : '-100%'},-50%)`:horizontal?`translate(${along},${negative?'-100%':'0'}) rotate(var(--kvick-tick-angle,0deg))`:`translate(${negative?'-100%':'0'},-50%)`},texts[i]);label.className='kvick-axis-tick-label';label.dataset.axisId=id;label.dataset.paneId=pane.id;label.dataset.side=axis.side;
          });
          if (axis.label && !round) {
            const distance=tickLane+labelLane/2+offset;
            const x=horizontal?rect.x+rect.width/2:negative?rect.x-distance:rect.x+rect.width+distance;
            const y=!horizontal?rect.y+rect.height/2:negative?rect.y-distance:rect.y+rect.height+distance;
            const label=node('span',group,{position:'absolute',left:`${x}px`,top:`${y}px`,fontSize:'12px',whiteSpace:'nowrap',pointerEvents:'auto',transform:`translate(-50%,-50%)${horizontal?'':negative?' rotate(-90deg)':' rotate(90deg)'}`},axis.label);label.className='kvick-axis-label';label.dataset.axisId=id;label.dataset.paneId=pane.id;label.dataset.side=axis.side;
          }
        }
      }
      if (!disposed) {axes.replaceChildren(...fragment.childNodes);axesKey=key;}
    }
    function sameInput(a: RendererInput | undefined,b: RendererInput) {
      return a?.definition===b.definition && a.data===b.data && a.seriesStyleOverrides===b.seriesStyleOverrides &&
        JSON.stringify([a.axisDomains,a.seriesVisibility,a.plotRects])===JSON.stringify([b.axisDomains,b.seriesVisibility,b.plotRects]);
    }
    async function paint(force=false) {
      const input=chart.resolvedAtoms.renderInput!.get();
      if (!initialized||!input||disposed||!width||!height) return;
      updateLegend();
      if (!force&&sameInput(applied,input)) return;
      checked(await renderer.setRenderInput(input));
      const domains=checked(await renderer.resolvedAxisDomains());
      checked(await renderer.render());
      if (disposed) return;
      // Publish native domains after remembering canonical input, preventing a
      // second scene update when the core reconciles the renderer's answer.
      applied={...input,axisDomains:domains};
      chart.setRendererAxisDomains(domains);
      await drawAxes(applied);
      if (disposed) return;
      figure.dataset.status='rendered';copy.disabled=false;alert.hidden=true;alert.removeAttribute('role');
    }
    async function measure() {
      const bounds=figure.getBoundingClientRect();
      const nextWidth=Math.floor(bounds.width), nextHeight=Math.floor(bounds.height);
      if (!nextWidth||!nextHeight) return;
      const nextRatio=dense ? 1 : Math.min(Math.max(devicePixelRatio||1,1),2);
      if (initialized&&nextWidth===width&&nextHeight===height&&nextRatio===ratio) return;
      width=nextWidth;height=nextHeight;ratio=nextRatio;
      const rects: RendererPlotRect[]=panes.map(({pane,start,size,index,margin})=>{
        const horizontal=layout.direction==='horizontal';
        const available=(horizontal?width:height-header)-gap*(panes.length-1);
        const position=start*available+index*gap, extent=size*available;
        return {paneId:pane.id,x:(horizontal?position:0)+margin.left,y:header+(horizontal?0:position)+margin.top,
          width:Math.max(1,(horizontal?extent:width)-margin.left-margin.right),height:Math.max(1,(horizontal?height-header:extent)-margin.top-margin.bottom)};
      });
      plots.replaceChildren();
      for (const rect of rects) {
        const plot=node('div',plots,{position:'absolute',left:`${rect.x}px`,top:`${rect.y}px`,width:`${rect.width}px`,height:`${rect.height}px`});
        plot.dataset.pane=rect.paneId;
      }
      chart.setPlotRects(rects);
      if (!initialized) {
        if (initializationAttempted) return;
        initializationAttempted=true;
        surface=canvas.transferControlToOffscreen();
        checked(await renderer.initialize({canvas:surface,width,height,devicePixelRatio:ratio}));
        initialized=true;
      } else checked(await renderer.resize({canvas:surface!,width,height,devicePixelRatio:ratio}));
      await paint(true);
    }
    const inputSubscription=chart.resolvedAtoms.renderInput!.subscribe(()=>enqueue('paint',()=>paint()));
    cleanups.push(()=>inputSubscription.unsubscribe());
    const resize=new ResizeObserver(()=>enqueue('surface',measure));resize.observe(figure);cleanups.push(()=>resize.disconnect());
    cleanups.push(observePreviewColors(element,colors=>{
      const original=model.definition.theme;
      const background=original?.background ?? colors[0], behind=backdrop(original?.background,colors[0]), look=lookFor(behind), border=original?.grid?.color ?? colors[2];
      const foreground=behind===colors[0] ? cssColor(colors[1]) : inkOn(behind);
      preview.style.background=cssColor(background);preview.style.color=foreground;
      preview.style.setProperty('--kc-border',cssColor(border));
      tooltip.style.background=cssColor(behind);
      colors.slice(4).forEach((color,i)=>preview.style.setProperty(`--kc-series-${i}`,cssColor(color)));
      // The theme of the chart itself wins.
      chart.setBaseTheme({...look,background,grid:{...look.grid,color:colors[2]},axisLine:{color:colors[3]},palette:colors.slice(4)});
    },Math.max(model.definition.series.length,slices?.names.length ?? 0),model.definition.theme?.background));
    function showHover(hover: RendererPickResult, keyboard=false) {
      if (disposed) return;
      chart.setHover(hover,keyboard?'keyboard':'renderer');
      tooltip.hidden=!hover.active||payload.interaction?.tooltip===false;
      tooltip.replaceChildren();
      if (!hover.active) return;
      for (const item of hover.items) {
        let text=`${model.seriesById.get(item.seriesId)?.label ?? item.seriesId}: ${formatAxisDetailValue(item.x,model.axesById.get(item.xAxisId))} / ${formatAxisDetailValue(item.mark==='area' ? item.values?.value ?? item.y : item.y,model.axesById.get(item.yAxisId))}`;
        for (const [key,value] of Object.entries(item.values ?? {})) text+=` · ${key}: ${formatAxisDetailValue(value,key==='x2'?model.axesById.get(item.xAxisId):item.mark==='heatmap'?undefined:model.axesById.get(item.yAxisId))}`;
        node('div',tooltip,{},text);
      }
      tooltip.style.left=`${Math.max(0,Math.min((hover.pointerX ?? hover.canvasX)+12,width-tooltip.offsetWidth))}px`;
      tooltip.style.top=`${Math.max(0,Math.min((hover.pointerY ?? hover.canvasY)+12,height-tooltip.offsetHeight))}px`;
      if (keyboard) announcement.textContent=tooltip.textContent;
    }
    cleanups.push(connectInput({canvas,figure,selection,chart,renderer,interaction:payload.interaction ?? {},enqueue,paint,showHover,isReady:()=>initialized&&!disposed}));
    let copying=false;
    copy.addEventListener('click',()=>{
      if (copying) return;
      copying=true;copy.disabled=true;copy.textContent='Copying…';copyStatus.textContent='';
      void copyChartPng(figure,idle().then(()=>renderer.render())).then(()=>{copyStatus.textContent='Copied';},error=>{copyStatus.textContent=`Could not copy PNG: ${message(error)}`;}).finally(()=>{copying=false;copy.disabled=false;copy.textContent='Copy PNG';});
    },{signal:abort.signal});
    const removal=new MutationObserver(()=>{if(!element.isConnected) dispose();});
    removal.observe(document.body,{childList:true,subtree:true});
    const root=element.getRootNode();
    if (root instanceof ShadowRoot) removal.observe(root,{childList:true,subtree:true});
    cleanups.push(()=>removal.disconnect());
    enqueue('surface',measure);
    return {chart,dispose};
  } catch(error) {
    dispose();element.dataset.status='error';element.setAttribute('role','alert');element.textContent=`KvickChart could not start: ${message(error)}`;
    return undefined;
  }
}
