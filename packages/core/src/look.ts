import { colorFromHex } from "./color.ts";
import type { ChartThemeInput, Color } from "./types.ts";

const colors = (hexes: string): readonly Color[] => hexes.split(" ").map((hex) => colorFromHex(hex));

/** The colors differ in brightness too, so that charts stay readable in grey. */
const palettes = {
  light: colors("#0a5c78 #c8452f #dda53f #8fbccb #6d4a86 #6f9a4c #d58aa0 #4d5a66"),
  dark: colors("#3b93b4 #dd604a #dba94c #a3cfdd #9477ba #84ab5e #de94ac #66727f"),
};
const cells = {
  light: colors("#e9f1f4 #8fbccb #16718d #083040"),
  dark: colors("#1d2b33 #1f5b73 #3b93b4 #d5edf5"),
};

/** Series without a color and without a theme take these. Keep them in step with PALETTE in src/chart.rs. */
export const DEFAULT_SERIES_PALETTE: readonly Color[] = palettes.light;

const look = (mode: "light" | "dark"): ChartThemeInput => ({
  palette: palettes[mode],
  grid: { horizontal: true, vertical: false },
  marks: {
    line: { stroke: { join: "round" }, outline: 1.5 },
    area: { fill: { opacity: 0.13 }, stroke: { join: "round" } },
    bar: { cornerRadius: 2, stackGap: 1.5 },
    heatmap: { colors: cells[mode], gap: 1 },
    candlestick: { risingColor: palettes[mode][0]!, fallingColor: palettes[mode][1]! },
  },
});

/**
 * The look of `KvickChart`, for charts that you build from the parts. The parts themselves draw plain
 * marks. Pass one as the `theme` of a definition, or spread it and change what you like.
 */
export const kvickTheme: Readonly<Record<"light" | "dark", ChartThemeInput>> = {
  light: look("light"),
  dark: look("dark"),
};
