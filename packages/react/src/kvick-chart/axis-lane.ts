import { useRef } from "react";
import { formatAxisTickValues, type NormalizedAxisDefinition, type RendererInput } from "@kvickchart/core";

let text: CanvasRenderingContext2D | null | undefined;

/** How many pixels the longest of these texts takes. */
export function textWidth(texts: readonly string[], font: string): number {
  if (text === undefined && typeof document !== "undefined") text = document.createElement("canvas").getContext("2d");
  if (text) text.font = font;
  return Math.max(0, ...texts.map((value) => text?.measureText(value).width ?? value.length * 6.5));
}

/** Round values in a domain, about as many as an axis of this chart shows. */
function roundValues([start, end]: readonly [number, number], count: number): number[] {
  const raw = Math.abs(end - start) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = power * [1, 2, 5, 10].find((factor) => factor * power >= raw * 0.999)!;
  const low = Math.ceil(Math.min(start, end) / step);
  const high = Math.floor(Math.max(start, end) / step);
  return high - low < 100 ? Array.from({ length: Math.max(0, high - low + 1) }, (_, index) => (low + index) * step) : [];
}

function labels(axis: NormalizedAxisDefinition, domain: readonly [number, number]): readonly string[] {
  if (axis.categories) return axis.categories.slice(0, 500).map((category) =>
    typeof category === "string" ? category : category.label ?? category.id);
  if (!(domain[1] > domain[0])) return [];
  return [3, 7].flatMap((count) => {
    const values = roundValues(domain, count);
    return formatAxisTickValues(values, axis, { domain });
  });
}

/**
 * How wide the numbers beside the plots are. It only grows, so that a plot keeps its place while the
 * reader zooms, and it grows in steps, so that charts above each other mostly line up.
 */
export function useAxisLane(requested: number | undefined): (input: RendererInput | undefined) => number {
  const last = useRef<{ domains: unknown; definition: unknown; lane: number }>(undefined);
  return (input) => {
    if (requested !== undefined) return Number.isFinite(requested) ? Math.max(32, requested) : 64;
    if (!input) return last.current?.lane ?? 40;
    const { axisDomains, definition } = input;
    const known = last.current;
    if (known?.domains === axisDomains && known.definition === definition) return known.lane;
    const widths = definition.axes.map((axis) => {
      const domain = axis.dimension === "y" && axisDomains[axis.id]?.domain;
      return domain ? textWidth(labels(axis, domain), "11px sans-serif") : 0;
    });
    const needed = Math.min(144, Math.ceil((Math.max(...widths) + 14) / 8) * 8);
    const lane = Math.max(32, needed, known?.definition === definition ? known.lane : 0);
    last.current = { domains: axisDomains, definition, lane };
    return lane;
  };
}
