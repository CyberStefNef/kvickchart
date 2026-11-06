import { colorFromHex, DEFAULT_SERIES_PALETTE, type Color, type ChartThemeInput } from "@kvickchart/core";

/** Resolve CSS colors, including variables and modern color spaces, in an element's scope. */
export function colorsFromCss(values: readonly string[], element: Element = document.documentElement): readonly Color[] {
  const probe = document.createElement("span");
  probe.style.display = "none";
  element.append(probe);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    probe.remove();
    throw new Error("CSS color resolution requires a 2D canvas context");
  }
  try {
    return values.map(value => {
      if (!CSS.supports("color", value)) throw new Error(`Invalid CSS color: ${value}`);
      probe.style.color = value;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(probe).color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
      const hex = "#" + [r!, g!, b!].map(channel => channel.toString(16).padStart(2, "0")).join("");
      return colorFromHex(hex, alpha! / 255);
    });
  } finally {
    probe.remove();
  }
}

/**
 * Resolve the standard frame's CSS paint tokens into the shared chart theme.
 * Explicit theme fields win. Series-level settings still override theme defaults.
 * Call after a theme change, outside pointer handlers. CSS only supplies colors;
 * stroke/marker geometry stays in ChartThemeInput and series settings.
 */
export function themeFromCss(
  element: Element,
  explicit: ChartThemeInput = {},
  paletteSize = 0,
): ChartThemeInput {
  if (!Number.isInteger(paletteSize) || paletteSize < 0 || paletteSize > 256) {
    throw new Error("CSS palette size must be an integer from 0 to 256");
  }
  const style = getComputedStyle(element);
  const read = (token: string): Color | undefined => {
    if (!style.getPropertyValue(token).trim()) return undefined;
    return colorsFromCss([`var(${token})`], element)[0];
  };
  const background = explicit.background ?? read("--kvick-background");
  const gridColor = explicit.grid?.color ?? read("--kvick-grid-color");
  const axisColor = explicit.axisLine?.color ?? read("--kvick-axis-color");
  const palette = explicit.palette ?? (paletteSize ? Array.from({ length: paletteSize }, (_, i) => {
    const color = read(`--kvick-series-${i}`);
    return color ?? DEFAULT_SERIES_PALETTE[i % DEFAULT_SERIES_PALETTE.length]!;
  }) : undefined);
  return {
    ...explicit,
    ...(background ? { background } : {}),
    ...(gridColor ? { grid: { ...explicit.grid, color: gridColor } } : {}),
    ...(axisColor ? { axisLine: { ...explicit.axisLine, color: axisColor } } : {}),
    ...(palette ? { palette } : {}),
  };
}
