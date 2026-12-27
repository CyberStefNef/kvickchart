import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ChartDefinitionInput, Color } from "@kvickchart/core";
import { useChartLineEnds, useChartRendererInput, type ChartLineEnd } from "../chart.tsx";
import { textWidth } from "./axis-lane.ts";
import { useLegendItems } from "./legend.tsx";
import { cssColor } from "./shared.ts";

const lineHeight = 17;
const besideLine = 9;
/** With more names than this, a legend is easier to read. */
const mostNames = 8;
const leastWidth = 420;

type Definition = Pick<ChartDefinitionInput, "axes" | "panes" | "series">;

/** The series whose names can stand at the ends of their lines, or none if another legend fits better. */
export function namedLines({ axes, panes, series }: Definition): readonly string[] {
  const fits = series.length > 1 && series.length <= mostNames && panes.length === 1
    && axes.every(({ side }) => side !== "right")
    && series.every((one) => one.type === "line" || (one.type === "area" && !one.stack && !one.baselineField));
  return fits ? series.map(({ id }) => id) : [];
}

/** How much room the names need beside the plot, or `undefined` where a chart is too small for them. */
export function useNameLane(root: RefObject<HTMLElement | null>, names: readonly string[]): number | undefined {
  const [lane, setLane] = useState<number>();
  const key = names.join("\n");
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !key) return setLane(undefined);
    const lines = key.split("\n");
    const measure = () => {
      const longest = textWidth(lines, `600 12px ${getComputedStyle(element).fontFamily}`);
      const { clientWidth, clientHeight } = element;
      const needed = Math.ceil(longest) + besideLine + 10;
      const fits = clientWidth >= leastWidth && needed <= clientWidth * 0.3 && lines.length * lineHeight <= clientHeight - 60;
      setLane(fits ? needed : undefined);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [root, key]);
  return lane;
}

/** The names of lines beside their last visible points. A click hides or shows a line. */
export function KvickChartLineNames({ seriesIds }: { readonly seriesIds: readonly string[] }) {
  const { series, itemProps } = useLegendItems();
  const background = useChartRendererInput((input) => input?.definition.theme?.background);
  const plot = useChartRendererInput((input) => input?.plotRects[0]);
  const box = useRef<HTMLDivElement>(null);
  const known = useRef<readonly ChartLineEnd[]>([]);
  const place = () => {
    if (!box.current || !plot) return;
    const ends = new Map(known.current.map((end) => [end.seriesId, end]));
    const tops = nameTops(seriesIds.map((id) => ends.get(id)?.canvasY), plot.y, plot.y + plot.height);
    const [names, dots] = Array.from(box.current.children, ({ children }) => children) as [HTMLCollectionOf<HTMLElement>, HTMLCollectionOf<HTMLElement>];
    seriesIds.forEach((id, index) => {
      const end = ends.get(id);
      const name = names[index]!.style;
      name.transform = `translate(${plot.x + plot.width + besideLine}px, ${tops[index]}px)`;
      name.visibility = "visible";
      const dot = dots[index]!.style;
      dot.visibility = end?.last ? "visible" : "hidden";
      if (end) dot.transform = `translate(${end.canvasX}px, ${end.canvasY}px)`;
    });
  };
  useChartLineEnds((ends) => { known.current = ends; place(); }, seriesIds);
  useLayoutEffect(place);
  return (
    <div ref={box} className="kvick-line-names" data-slot="kvick-chart-line-names">
      <div role="group" aria-label="Chart legend">
        {seriesIds.map((id) => (
          <button key={id} {...itemProps(id)} style={{ color: readableColor(series[id]?.color, background) }}>
            {series[id]?.label ?? id}
          </button>
        ))}
      </div>
      <div aria-hidden="true">
        {seriesIds.map((id) => <i key={id} style={{ backgroundColor: cssColor(series[id]?.color) }} />)}
      </div>
    </div>
  );
}

/** Upper edges for names that want to be centered on these heights, without one covering another. */
export function nameTops(heights: readonly (number | undefined)[], top: number, bottom: number): readonly number[] {
  // Lines that are hidden or out of view have their names at the bottom.
  const order = heights.map((_, index) => index).sort((a, b) => (heights[a] ?? Infinity) - (heights[b] ?? Infinity) || a - b);
  const tops: number[] = [];
  let next = -Infinity;
  for (const index of order) {
    tops[index] = Math.max(next, Math.min(heights[index] ?? Infinity, bottom) - lineHeight / 2);
    next = tops[index]! + lineHeight;
  }
  let limit = bottom + lineHeight / 2;
  for (const index of order.reverse()) {
    tops[index] = Math.min(tops[index]!, limit - lineHeight);
    limit = tops[index]!;
  }
  const over = Math.max(0, top - lineHeight / 2 - limit);
  return tops.map((value) => Math.round(value + over));
}

const luminance = ([red, green, blue]: Color) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;

/** The color of a line, darker or lighter as far as small text needs it on this background. */
export function readableColor(color: Color | undefined, background: Color = [1, 1, 1, 1]): string | undefined {
  if (!color) return undefined;
  const behind = luminance(background);
  const ink = behind > 0.18 ? 0 : 1;
  for (let share = 0; share <= 1; share += 0.05) {
    const mixed = color.map((part, index) => (index < 3 ? part + (ink - part) * share : 1)) as unknown as Color;
    const light = [luminance(mixed), behind].sort((a, b) => b - a);
    if ((light[0]! + 0.05) / (light[1]! + 0.05) >= 4.5) return cssColor(mixed);
  }
  return undefined;
}
