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
  const seriesTokens = Array.from({ length: explicit.palette ? 0 : paletteSize }, (_, i) => `--kvick-series-${i}`);
  const tokens = [
    ...(explicit.background ? [] : ["--kvick-background"]),
    ...(explicit.grid?.color ? [] : ["--kvick-grid-color"]),
    ...(explicit.axisLine?.color ? [] : ["--kvick-axis-color"]),
    ...seriesTokens,
  ].filter(token => style.getPropertyValue(token).trim());
  const resolved = tokens.length ? colorsFromCss(tokens.map(token => `var(${token})`), element) : [];
  const colors = new Map(tokens.map((token, i) => [token, resolved[i]!]));
  const background = explicit.background ?? colors.get("--kvick-background");
  const gridColor = explicit.grid?.color ?? colors.get("--kvick-grid-color");
  const axisColor = explicit.axisLine?.color ?? colors.get("--kvick-axis-color");
  const palette = explicit.palette ?? (paletteSize ? seriesTokens.map((token, i) =>
    colors.get(token) ?? DEFAULT_SERIES_PALETTE[i % DEFAULT_SERIES_PALETTE.length]!) : undefined);
  return {
    ...explicit,
    ...(background ? { background } : {}),
    ...(gridColor ? { grid: { ...explicit.grid, color: gridColor } } : {}),
    ...(axisColor ? { axisLine: { ...explicit.axisLine, color: axisColor } } : {}),
    ...(palette ? { palette } : {}),
  };
}
