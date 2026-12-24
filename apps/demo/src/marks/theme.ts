import type { ChartDefinitionInput } from "@kvickchart/react";
import { colorFromHex } from "@kvickchart/core";

// Shared public conversion keeps CSS swatches and renderer inputs consistent.
const color = colorFromHex;

export const exampleCssColors = {
  palette: ["#2563eb", "#60a5fa", "#93c5fd", "#1e3a8a"],
  positive: "#059669",
  negative: "#e11d48",
  grid: { light: "#eeeeee", dark: "#292929" },
} as const;
export const examplePalette = exampleCssColors.palette.map((hex) => color(hex));
export const examplePositive = color(exampleCssColors.positive);
export const exampleNegative = color(exampleCssColors.negative);

// Shared by the native examples and the SVG comparison.
export const exampleMarkStyles = {
  area: { fill: { opacity: 0.25 }, stroke: { width: 1.5, opacity: 0.8 } },
  bar: { cornerRadius: 4, fill: { opacity: 1 }, stroke: { width: 1, opacity: 0.9 } },
  line: { stroke: { width: 2.2 } },
  scatter: {
    shape: "circle", radius: 4,
    fill: { opacity: 0.9 }, stroke: { width: 1.25, opacity: 1 },
  },
} as const;

export function exampleTheme(mode: "light" | "dark"): NonNullable<ChartDefinitionInput["theme"]> {
  return {
    background: mode === "dark" ? color("#171717") : color("#ffffff"),
    palette: examplePalette,
    grid: { color: color(exampleCssColors.grid[mode]), width: 1, vertical: false },
    axisLine: { color: [0, 0, 0, 0], width: 1, tickLength: 0 },
  };
}
