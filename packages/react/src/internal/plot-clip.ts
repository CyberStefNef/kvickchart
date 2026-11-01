import type { RendererPlotRect } from "@kvickchart/core";

type Radius = readonly [number, number];
export type PlotClip = {
  readonly rect: RendererPlotRect;
  /** Top-left, top-right, bottom-right, bottom-left, in CSS pixels. */
  readonly radii: readonly [Radius, Radius, Radius, Radius];
};

/** Resolve the CSS border curve into the padding box used by native geometry. */
export function measurePlotClip(rect: RendererPlotRect, style: CSSStyleDeclaration): PlotClip {
  const px = (value: string) => Math.max(0, Number.parseFloat(value) || 0);
  const top = px(style.borderTopWidth),
    right = px(style.borderRightWidth);
  const bottom = px(style.borderBottomWidth),
    left = px(style.borderLeftWidth);
  const radius = (value: string): Radius => {
    const [x = "0", y = x] = value.split(/\s+/);
    return [
      px(x) * (x.endsWith("%") ? rect.width / 100 : 1),
      px(y) * (y.endsWith("%") ? rect.height / 100 : 1),
    ];
  };
  const outer = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ].map(radius);
  const fit = Math.min(
    1,
    ...[
      rect.width / Math.max(outer[0]![0] + outer[1]![0], Number.EPSILON),
      rect.width / Math.max(outer[3]![0] + outer[2]![0], Number.EPSILON),
      rect.height / Math.max(outer[0]![1] + outer[3]![1], Number.EPSILON),
      rect.height / Math.max(outer[1]![1] + outer[2]![1], Number.EPSILON),
    ],
  );
  const inner = (index: number, x: number, y: number): Radius => [
    Math.max(0, outer[index]![0] * fit - x),
    Math.max(0, outer[index]![1] * fit - y),
  ];
  return {
    rect: {
      ...rect,
      x: rect.x + left,
      y: rect.y + top,
      width: Math.max(0, rect.width - left - right),
      height: Math.max(0, rect.height - top - bottom),
    },
    radii: [
      inner(0, left, top),
      inner(1, right, top),
      inner(2, right, bottom),
      inner(3, left, bottom),
    ],
  };
}

/** One subpath per plot; the browser compositor unions them on the single canvas. */
export function plotClipPath(clip: PlotClip, offsetX = 0, offsetY = 0): string {
  const {
    rect,
    radii: [tl, tr, br, bl],
  } = clip;
  const x = rect.x + offsetX,
    y = rect.y + offsetY;
  const r = x + rect.width,
    b = y + rect.height;
  const corner = (radius: Radius, endX: number, endY: number) =>
    radius[0] && radius[1]
      ? `A${radius[0]} ${radius[1]} 0 0 1 ${endX} ${endY}`
      : `L${endX} ${endY}`;
  return `M${x + tl[0]} ${y} H${r - tr[0]} ${corner(tr, r, y + tr[1])} V${b - br[1]} ${corner(br, r - br[0], b)} H${x + bl[0]} ${corner(bl, x, b - bl[1])} V${y + tl[1]} ${corner(tl, x + tl[0], y)} Z`;
}
