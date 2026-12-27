import { afterEach, expect, test, vi } from "vite-plus/test";
import { colorFromHex, DEFAULT_SERIES_PALETTE } from "@kvickchart/core";
import { themeFromCss } from "../src/css-colors";

// Model the browser's computed CSS color boundary. The adapter still performs
// real shared sRGB-to-linear conversion on the canvas result.
function scope(tokens: Record<string, string>) {
  const element = { append: vi.fn() };
  let probeColor = "";
  const canvas = { width: 0, height: 0, getContext: () => ({
    clearRect() {}, fillRect() {}, set fillStyle(value: string) { probeColor = value; },
    getImageData: () => ({ data: new Uint8ClampedArray([
      parseInt(probeColor.slice(1, 3), 16), parseInt(probeColor.slice(3, 5), 16),
      parseInt(probeColor.slice(5, 7), 16), 255,
    ]) }),
  }) };
  vi.stubGlobal("CSS", { supports: () => true });
  vi.stubGlobal("document", { createElement: (tag: string) => tag === "canvas" ? canvas : { style: {}, remove() {} } });
  vi.stubGlobal("getComputedStyle", (node: { style?: { color?: string } }) => ({
    getPropertyValue: (key: string) => tokens[key] ?? "",
    color: tokens[node.style?.color?.slice(4, -1) ?? ""],
  }));
  return element as unknown as Element;
}

afterEach(() => vi.unstubAllGlobals());

test("shared CSS tokens fill missing chart paint and use shared palette defaults", () => {
  const element = scope({ "--kvick-background": "#ffffff", "--kvick-grid-color": "#808080", "--kvick-series-0": "#ff0000" });
  const theme = themeFromCss(element, {}, 2);
  expect(theme.background).toEqual(colorFromHex("#ffffff"));
  expect(theme.grid?.color).toEqual(colorFromHex("#808080"));
  expect(theme.palette).toEqual([colorFromHex("#ff0000"), DEFAULT_SERIES_PALETTE[1]]);
  expect(theme.axisLine).toBeUndefined();
  expect(element.append).toHaveBeenCalledOnce();
});

test("explicit chart paint wins without mutating caller theme or reading missing tokens", () => {
  const explicit = { grid: { color: colorFromHex("#00ff00"), width: 3 }, palette: [colorFromHex("#0000ff")] };
  const element = scope({ "--kvick-grid-color": "#ff0000", "--kvick-series-0": "#ff0000" });
  const theme = themeFromCss(element, explicit, 1);
  expect(theme).toEqual(explicit);
  expect(theme.grid).not.toBe(explicit.grid);
  expect(element.append).not.toHaveBeenCalled();
  expect(explicit.grid.width).toBe(3);
});
