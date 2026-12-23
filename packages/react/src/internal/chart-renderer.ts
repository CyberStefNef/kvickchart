import { createAtom, useSelector, type Atom } from "@tanstack/react-store";
import type { KvickRendererBridge } from "@kvickchart/core";

type RendererAtom = Atom<KvickRendererBridge | undefined>;

const rendererAtoms = new WeakMap<object, RendererAtom>();
const noRenderer: RendererAtom = createAtom<KvickRendererBridge | undefined>(undefined);

/** Defines `chart.renderer` so that mounted surfaces notice a replacement. */
export function defineChartRenderer(
  chart: object,
  initial: KvickRendererBridge | undefined,
): void {
  const atom: RendererAtom = createAtom<KvickRendererBridge | undefined>(initial);
  rendererAtoms.set(chart, atom);
  Object.defineProperty(chart, "renderer", {
    get: () => atom.get(),
    set: (renderer: KvickRendererBridge | undefined) => atom.set(renderer),
    enumerable: true,
    configurable: true,
  });
}

/** Subscribes to the chart's current renderer. */
export function useChartRenderer(chart: {
  readonly renderer?: KvickRendererBridge;
}): KvickRendererBridge | undefined {
  const renderer = useSelector(rendererAtoms.get(chart) ?? noRenderer, (value) => value);
  return renderer ?? chart.renderer;
}
