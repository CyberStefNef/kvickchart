import {colorsFromCss} from '@kvickchart/wasm-renderer';
import {colorToHex, kvickTheme} from '@kvickchart/core';
import type {ChartThemeInput,Color,RendererBridgeResult,RendererFrameResult} from '@kvickchart/core';
type ReadyFrame = Promise<RendererBridgeResult<RendererFrameResult>>;

declare global {
  interface Window { KvickChartHost?: {copyPng: (dataUrl: string) => Promise<void>}; }
}

const background = 'var(--kvick-background, var(--kvickchart-preview-background, var(--vscode-editor-background, var(--jp-layout-color0, Canvas))))';
const foreground = 'var(--kvick-foreground, var(--kvickchart-preview-foreground, var(--vscode-editor-foreground, var(--jp-ui-font-color1, CanvasText))))';
const lines = (ink: string, ground: string) => [
  `var(--kvick-grid-color, color-mix(in srgb, ${ink} 10%, ${ground}))`,
  `var(--kvick-axis-color, color-mix(in srgb, ${ink} 22%, ${ground}))`];

export function cssColor(color: Color): string {
  return `${colorToHex(color)}${Math.round(color[3]*255).toString(16).padStart(2,'0')}`;
}

export function lookFor(background: Color): ChartThemeInput {
  return kvickTheme[background[0]*.2126+background[1]*.7152+background[2]*.0722<.2 ? 'dark' : 'light'];
}

/** The color behind the chart: a see-through background shows the page. */
export function backdrop(own: Color | undefined, page: Color): Color {
  return own && own[3] >= .5 ? own : page;
}

/** The text on a background that the chart brings along, whatever color the page has. */
export const inkOn = (ground: Color) => ground[0]*.2126+ground[1]*.7152+ground[2]*.0722 > .4 ? '#222' : '#eee';

/** The background, the text, the grid, the axis lines and then the series. */
function resolveColors(element: HTMLElement, paletteSize: number, own?: Color): readonly Color[] {
  const page = colorsFromCss([background,foreground],element), behind = backdrop(own,page[0]);
  const palette = lookFor(behind).palette!;
  return [...page, ...colorsFromCss(behind===page[0] ? lines(foreground,background) : lines(inkOn(behind),cssColor(behind)),element), ...colorsFromCss(Array.from({length:Math.max(paletteSize,palette.length)},(_,i)=>
    `var(--kvick-series-${i},${cssColor(palette[i % palette.length])})`),element)];
}

export function observePreviewColors(element: HTMLElement, update: (colors: readonly Color[]) => void, paletteSize = 0, own?: Color): () => void {
  let previous: readonly Color[] = [];
  const resolve = () => {
    const next = resolveColors(element,paletteSize,own);
    if (previous.length === next.length && previous.every((c,i)=>c.every((v,j)=>v===next[i][j]))) return;
    previous = next;
    update(next);
  };
  resolve();
  const observer = new MutationObserver(resolve);
  // Editor themes inherit across notebook shadow roots too.
  for (let ancestor: Element | null = element; ancestor;) {
    observer.observe(ancestor,{attributes:true,attributeFilter:['class','style','data-jp-theme-light','data-jp-theme-name']});
    const root = ancestor.getRootNode();
    ancestor = ancestor.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  const media = matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change',resolve);
  window.addEventListener('kvickchart-theme-change',resolve);
  return () => {observer.disconnect();media.removeEventListener('change',resolve);window.removeEventListener('kvickchart-theme-change',resolve);};
}

async function pngBlob(element: HTMLElement, ready: ReadyFrame): Promise<Blob> {
  const frame = await ready;
  if (frame.status === 'error') throw new Error(frame.error.message);
  await document.fonts.ready;
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  // This dependency belongs only to the optional Python viewer, never the web library.
  const {toBlob} = await import('html-to-image');
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) throw new Error('Chart is not visible');
  const pixelRatio = Math.min(devicePixelRatio || 1,2,Math.sqrt(16_000_000/(rect.width*rect.height)));
  const blob = await toBlob(element,{pixelRatio,skipFonts:true});
  if (!blob) throw new Error('PNG capture failed');
  return blob;
}

export async function copyChartPng(element: HTMLElement, ready: ReadyFrame): Promise<void> {
  const pending = pngBlob(element,ready);
  if (window.KvickChartHost?.copyPng) {
    const blob = await pending;
    const dataUrl = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('PNG encoding failed'));
      reader.readAsDataURL(blob);
    });
    await window.KvickChartHost.copyPng(dataUrl);
  } else {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      // Consume a rejected export too when the clipboard API is unavailable.
      await pending;
      throw new Error('Image clipboard access is unavailable in this frontend');
    }
    // Start the write during the click's user activation; browsers may await the PNG.
    await navigator.clipboard.write([new ClipboardItem({'image/png':pending})]);
  }
}
