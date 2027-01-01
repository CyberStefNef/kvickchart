import {
  axisValueFraction,
  type RendererInput,
  type RendererPickItem,
  type RendererPickResult,
} from "@kvickchart/core";

export type ActivePickResult = Extract<RendererPickResult, { readonly active: true }>;

type AxisDomains = RendererInput["axisDomains"];

/** Whether every axis that a reader or the app has fixed shows the same part of the data. */
export function sameFixedDomains(previous: AxisDomains, next: AxisDomains): boolean {
  if (previous === next) return true;
  return [...new Set([...Object.keys(previous), ...Object.keys(next)])].every((id) => {
    const a = previous[id];
    const b = next[id];
    if (a?.source !== "fixed" && b?.source !== "fixed") return true;
    return a?.source === b?.source && a?.domain[0] === b?.domain[0] && a?.domain[1] === b?.domain[1];
  });
}

/** Whether all rows of `previous` are still in `next`, at the same places. */
function onlyGrew(previous: RendererInput["data"], next: RendererInput["data"]): boolean {
  if (previous === next) return true;
  if (previous.fields.size !== next.fields.size) return false;
  for (const [id, field] of previous.fields) {
    const grown = next.fields.get(id);
    if (grown === field) continue;
    if (!grown || grown.length < field.length) return false;
    const continues =
      field.kind === "numeric"
        ? grown.kind === "numeric" && field.history !== undefined && field.history === grown.history
        : field.kind === "range"
          ? grown.kind === "range" && field.start === grown.start && field.step === grown.step
          : field.kind === "residentNumeric" && grown.kind === "residentNumeric" &&
            field.source.id === grown.source.id && field.source.column === grown.source.column;
    if (!continues) return false;
  }
  return true;
}

/** Whether a pinned reading still describes the same marks, as it does when rows arrive. */
export function keepsReading(previous: RendererInput | undefined, next: RendererInput | undefined): boolean {
  return previous === next || Boolean(
    previous && next &&
    previous.definition === next.definition &&
    previous.seriesVisibility === next.seriesVisibility &&
    previous.plotRects === next.plotRects &&
    sameFixedDomains(previous.axisDomains, next.axisDomains) &&
    onlyGrew(previous.data, next.data),
  );
}

type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

const sameRect = (left: Rect, right: Rect) =>
  left.x === right.x && left.y === right.y && left.width === right.width && left.height === right.height;

/** Whether the series of a reading still draw the same kind of mark. */
export function sameMarks(reading: ActivePickResult, previous: RendererInput, next: RendererInput): boolean {
  return reading.items.every(({ seriesId }) => {
    const [from, to] = [previous, next].map(({ definition }) => definition.series.find(({ id }) => id === seriesId)?.type);
    return from === to;
  });
}

/** Whether the axes of a reading show the same in the same place. */
export function sameReadingPlace(reading: ActivePickResult, previous: RendererInput, next: RendererInput): boolean {
  const [rect, into] = [previous, next].map(({ plotRects }) => plotRects?.find(({ paneId }) => paneId === reading.paneId));
  return Boolean(rect && into && sameRect(rect, into)) &&
    [reading.xAxisId, ...reading.items.map((item) => item.yAxisId)].every((id) => {
      const [from, to] = [previous, next].map((input) => input.axisDomains[id]?.domain);
      return from?.[0] === to?.[0] && from?.[1] === to?.[1];
    });
}

/** The reading where its marks are in `next`, or undefined where that cannot be derived from the axes. */
export function moveReading(
  reading: ActivePickResult,
  previous: RendererInput,
  next: RendererInput,
): ActivePickResult | undefined {
  const move = (paneId: string, axisId: string, dimension: "x" | "y", pixel: number) => {
    const rect = previous.plotRects?.find((candidate) => candidate.paneId === paneId);
    const into = next.plotRects?.find((candidate) => candidate.paneId === paneId);
    const scale = previous.definition.axes.find((axis) => axis.id === axisId)?.scale;
    const from = previous.axisDomains[axisId]?.domain;
    const to = next.axisDomains[axisId]?.domain;
    if (!rect || !into || !from || !to) return Number.NaN;
    const [first, last] = scale?.reverse ? [from[1], from[0]] : from;
    const sameDomain = from[0] === to[0] && from[1] === to[1];
    if (sameDomain && sameRect(rect, into)) return pixel;
    const start = sameDomain ? 0 : axisValueFraction(scale, to, first);
    const span = sameDomain ? 1 : axisValueFraction(scale, to, last) - start;
    return dimension === "x"
      ? into.x + (start + ((pixel - rect.x) / rect.width) * span) * into.width
      : into.y + (1 - start - (1 - (pixel - rect.y) / rect.height) * span) * into.height;
  };
  const moveItem = (item: RendererPickItem): RendererPickItem => ({
    ...item,
    ...(item.canvasX === undefined ? {} : { canvasX: move(item.paneId, item.xAxisId, "x", item.canvasX) }),
    ...(item.canvasY === undefined ? {} : { canvasY: move(item.paneId, item.yAxisId, "y", item.canvasY) }),
  });
  const items = reading.items.map(moveItem);
  const yAxisId = reading.items.find((item) => item.canvasY === reading.canvasY)?.yAxisId ?? reading.items[0]?.yAxisId;
  if (!yAxisId || reading.items.some((item) => item.geometry.kind === "arc" || item.mark === "radar")) return undefined;
  const canvasX = move(reading.paneId, reading.xAxisId, "x", reading.canvasX);
  const canvasY = move(reading.paneId, yAxisId, "y", reading.canvasY);
  if (![canvasX, canvasY, ...items.flatMap((item) => [item.canvasX ?? 0, item.canvasY ?? 0])].every(Number.isFinite)) return undefined;
  const { pointerX, pointerY, ...rest } = reading;
  return {
    ...rest,
    ...(pointerX === undefined ? {} : { pointerX: pointerX + canvasX - reading.canvasX }),
    ...(pointerY === undefined ? {} : { pointerY: pointerY + canvasY - reading.canvasY }),
    canvasX,
    canvasY,
    items,
  };
}
