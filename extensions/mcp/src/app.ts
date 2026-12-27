/**
 * The chart page inside a conversation (MCP Apps, 2026-01-26), and in saved files.
 * It draws with the normal KvickChart renderer. Apps that block WebAssembly or
 * workers get a picture that the server draws instead.
 */
import {colorsFromCss} from '@kvickchart/wasm-renderer';
import {colorToHex} from '@kvickchart/core';
import {mount} from '../../../packages/python/viewer/renderer';
import {buildChart, type BuiltChart, type ChartInput} from './chart';
import {drawNames} from './legend';

declare const __VERSION__: string;
type HostContext = {
  theme?: 'light' | 'dark'; displayMode?: string; availableDisplayModes?: string[];
  styles?: {variables?: Record<string, string | undefined>; css?: {fonts?: string}};
};
type Message = {jsonrpc?: string; id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: {message?: string}};
type ToolResult = {content?: {type: string; text?: string}[]; isError?: boolean};

const root = document.querySelector<HTMLElement>('#root')!, holder = document.querySelector<HTMLElement>('#chart')!;
const expand = document.querySelector<HTMLButtonElement>('#expand')!;
let input: ChartInput | undefined, context: HostContext = {}, live: Promise<boolean> | undefined;
let unmount = () => {}, drawing = 0, drawnFor = '', serverTools = false;

function note(text: string, role = 'alert') {
  unmount();
  const element = document.createElement('p');
  element.className = 'note';
  element.setAttribute('role', role);
  element.textContent = text;
  holder.replaceChildren(element);
  drawnFor = '';
}

/** Workers and WebAssembly are often blocked separately, so try both. */
function canDrawLive(): Promise<boolean> {
  try {
    new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
    const url = URL.createObjectURL(new Blob(['postMessage(typeof OffscreenCanvas)'], {type: 'text/javascript'}));
    const worker = new Worker(url);
    return new Promise<boolean>(done => {
      const finish = (result: boolean) => {worker.terminate(); URL.revokeObjectURL(url); done(result);};
      worker.onmessage = event => finish(event.data === 'function');
      worker.onerror = event => {event.preventDefault(); finish(false);};
      setTimeout(finish, 3000, false);
    });
  } catch {
    return Promise.resolve(false);
  }
}
const height = () => context.displayMode === 'fullscreen' ? Math.min(2000, Math.max(160, innerHeight - 48)) : undefined;

/** Keeps the names of a round chart in place while the live chart resizes. */
function showNames({names}: BuiltChart) {
  holder.classList.toggle('named', names !== undefined);
  const figure = holder.querySelector<HTMLElement>('.kvick-chart');
  if (!names || !figure) return;
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  layer.setAttribute('class', 'names');
  figure.append(layer);
  const place = () => {
    const box = figure.getBoundingClientRect(), plot = figure.querySelector('[data-pane]')?.getBoundingClientRect();
    if (plot) layer.innerHTML = drawNames(names, {x: plot.x - box.x, y: plot.y - box.y, width: plot.width, height: plot.height}, box.width);
  };
  const observer = new MutationObserver(records => {if (records.some(({target}) => !layer.contains(target))) place();});
  observer.observe(figure, {subtree: true, childList: true});
  place();
  return observer;
}

async function draw() {
  if (!input) return;
  const run = ++drawing, chart = input;
  let built;
  try {
    built = buildChart(chart, {height: height(), width: holder.clientWidth || undefined});
  } catch (error) {
    note(error instanceof Error ? error.message : String(error));
    return;
  }
  if (await (live ??= canDrawLive())) {
    if (run !== drawing) return;
    unmount();
    const view = mount(holder, built.payload);
    const names = showNames(built);
    const failed = new MutationObserver(() => {
      if (!holder.querySelector('[data-status="error"]') && holder.dataset.status !== 'error') return;
      // For example, no WebGL2. The server can still draw a picture.
      if (serverTools) {live = Promise.resolve(false); void draw();}
    });
    failed.observe(holder, {subtree: true, childList: true, attributes: true, attributeFilter: ['data-status']});
    unmount = () => {failed.disconnect(); names?.disconnect(); view?.dispose(); delete holder.dataset.status; unmount = () => {};};
    return;
  }
  if (!serverTools) {
    note('This app cannot draw interactive charts. Ask to save the chart as an HTML or PNG file instead.');
    return;
  }
  const width = Math.round(holder.getBoundingClientRect().width);
  const background = colorToHex(colorsFromCss([getComputedStyle(document.body).backgroundColor], document.body)[0]);
  const key = JSON.stringify([chart, width, built.payload.height, background]);
  if (!width || key === drawnFor) return;
  try {
    const result = await request('tools/call', {name: 'draw_chart_svg', arguments: {chart, width, height: built.payload.height, background}}) as ToolResult;
    if (run !== drawing) return;
    const text = result.content?.[0]?.text ?? '';
    if (result.isError) throw new Error(text);
    const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
    if (svg.localName !== 'svg') throw new Error('The server returned no picture');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', chart.title || 'Chart');
    unmount();
    holder.replaceChildren(svg);
    holder.dataset.status = 'picture';
    drawnFor = key;
    void draw(); // Does nothing unless the size or colors changed in the meantime.
  } catch (error) {
    if (run === drawing) note(`The chart could not be drawn: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const pending = new Map<number, {resolve: (value: unknown) => void; reject: (error: Error) => void}>();
let nextId = 1;
const post = (message: Message) => window.parent.postMessage({jsonrpc: '2.0', ...message}, '*');
function request(method: string, params: Record<string, unknown>): Promise<unknown> {
  const id = nextId++;
  post({id, method, params});
  return new Promise((resolve, reject) => pending.set(id, {resolve, reject}));
}
function applyContext(change: HostContext) {
  const mode = context.displayMode;
  context = {...context, ...change};
  const {style} = document.documentElement;
  if (context.theme) style.colorScheme = context.theme;
  for (const [name, value] of Object.entries(change.styles?.variables ?? {})) if (name.startsWith('--') && value) style.setProperty(name, value);
  expand.hidden = !context.availableDisplayModes?.includes('fullscreen') || context.displayMode === 'fullscreen';
  window.dispatchEvent(new Event('kvickchart-theme-change'));
  // A live chart follows theme changes itself; only a new size needs another draw.
  if (mode !== context.displayMode || holder.dataset.status === 'picture') void draw();
}

const saved = document.querySelector('#chart-data');
if (saved) {
  input = JSON.parse(saved.textContent!);
  void draw();
} else if (window.parent !== window) {
  addEventListener('message', event => {
    if (event.source !== window.parent) return;
    const message = event.data as Message;
    if (message?.jsonrpc !== '2.0') return;
    const {params = {}} = message;
    if (message.method === undefined) {
      const waiting = pending.get(message.id as number);
      pending.delete(message.id as number);
      if (message.error) waiting?.reject(new Error(message.error.message ?? 'The app refused the request'));
      else waiting?.resolve(message.result);
    } else if (message.method === 'ui/notifications/tool-input') {
      input = params.arguments as ChartInput;
      void draw();
    } else if (message.method === 'ui/notifications/tool-result') {
      const result = params as ToolResult;
      if (result.isError) {drawing++; input = undefined; note(result.content?.find(item => item.type === 'text')?.text ?? 'The chart could not be drawn.');}
    } else if (message.method === 'ui/notifications/tool-cancelled') {
      if (!input) note('The chart was cancelled.', 'status');
    } else if (message.method === 'ui/notifications/host-context-changed') applyContext(params as HostContext);
    else if (message.method === 'ui/resource-teardown') {
      unmount();
      post({id: message.id, result: {}});
    } else if (message.id !== undefined) {
      if (message.method === 'ping') post({id: message.id, result: {}});
      else post({id: message.id, error: {code: -32601, message: 'Method not found'}} as Message);
    }
  });
  expand.addEventListener('click', () => {
    request('ui/request-display-mode', {mode: 'fullscreen'}).then(result => applyContext({displayMode: (result as {mode?: string})?.mode}), () => {});
  });
  request('ui/initialize', {
    protocolVersion: '2026-01-26', appInfo: {name: 'kvickchart', version: __VERSION__},
    appCapabilities: {availableDisplayModes: ['inline', 'fullscreen']},
  }).then(result => {
    const {hostContext, hostCapabilities} = result as {hostContext?: HostContext; hostCapabilities?: {serverTools?: unknown}};
    serverTools = hostCapabilities?.serverTools !== undefined;
    applyContext(hostContext ?? {});
    post({method: 'ui/notifications/initialized', params: {}});
    let size = '', redraw: ReturnType<typeof setTimeout> | undefined;
    const redrawSoon = () => {clearTimeout(redraw); redraw = setTimeout(draw, 200);};
    addEventListener('resize', () => {if (context.displayMode === 'fullscreen') redrawSoon();});
    new ResizeObserver(() => {
      const box = root.getBoundingClientRect(), params = {width: Math.ceil(box.width), height: Math.ceil(box.height)};
      if (JSON.stringify(params) === size) return;
      size = JSON.stringify(params);
      // An expanded chart follows the window. Reporting its size could shrink the window in turn.
      if (context.displayMode !== 'fullscreen') post({method: 'ui/notifications/size-changed', params});
      if (holder.dataset.status === 'picture') redrawSoon();
    }).observe(root);
  }, error => note(`This app did not start the chart: ${error.message}`));
} else note('Open this page from an app that supports KvickChart.');
