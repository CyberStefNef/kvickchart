import type { ChartDefinitionInput } from "@kvickchart/react";
import { colorFromHex } from "@kvickchart/core";

const cssColors = {
  palette: ["#2563eb", "#60a5fa", "#93c5fd", "#1e3a8a"],
  positive: "#059669",
  negative: "#e11d48",
  grid: { light: "#eeeeee", dark: "#292929" },
} as const;
export const examplePalette = cssColors.palette.map((hex) => colorFromHex(hex));
export const examplePositive = colorFromHex(cssColors.positive);
export const exampleNegative = colorFromHex(cssColors.negative);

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
    background: mode === "dark" ? colorFromHex("#171717") : colorFromHex("#ffffff"),
    palette: examplePalette,
    grid: { color: colorFromHex(cssColors.grid[mode]), width: 1, vertical: false },
    axisLine: { color: [0, 0, 0, 0], width: 1, tickLength: 0 },
  };
}
