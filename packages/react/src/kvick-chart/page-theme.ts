import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { kvickTheme, type ChartBaseTheme } from "@kvickchart/core";
import { colorsFromCss } from "@kvickchart/wasm-renderer";

const largestPalette = 256;

const parentOf = (element: Element): Element | null =>
  element.parentElement ?? (element.getRootNode() as Partial<ShadowRoot>).host ?? null;

let pixel: CanvasRenderingContext2D | null | undefined;

/** Paints the backgrounds of an element and its ancestors over each other, as the page does. */
function backgroundOf(element: Element): { css: string; dark: boolean } {
  const layers: string[] = [];
  for (let current: Element | null = element; current; current = parentOf(current)) {
    layers.push(getComputedStyle(current).backgroundColor);
  }
  const scheme = getComputedStyle(document.documentElement).colorScheme ?? "";
  const darkPage = scheme.includes("dark") &&
    (!scheme.includes("light") || matchMedia("(prefers-color-scheme: dark)").matches);
  const base = darkPage ? "#121212" : "#ffffff";
  if (pixel === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    pixel = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!pixel) return { css: base, dark: darkPage };
  for (const color of [base, ...layers.reverse()]) {
    pixel.fillStyle = color;
    pixel.fillRect(0, 0, 1, 1);
  }
  const [red, green, blue] = pixel.getImageData(0, 0, 1, 1).data;
  // Perceived lightness of sRGB values, from 0 to 255.
  return {
    css: `rgb(${red}, ${green}, ${blue})`,
    dark: 0.299 * red! + 0.587 * green! + 0.114 * blue! < 128,
  };
}

/** Calls back when something changes that usually switches a page between light and dark. */
function watchPage(element: Element, onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  for (let current: Element | null = element; current; current = parentOf(current)) {
    observer.observe(current, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-mode"] });
  }
  const media = matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onChange);
  // A page that fades between its colors only shows the new ones at the end.
  const faded = (event: TransitionEvent) => {
    if (/color/.test(event.propertyName) && (event.target as Node).contains(element)) onChange();
  };
  document.addEventListener("transitionend", faded);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", onChange);
    document.removeEventListener("transitionend", faded);
  };
}

const watchBody = (onChange: () => void) => watchPage(document.body, onChange);
const bodyTheme = () => (backgroundOf(document.body).dark ? "dark" : "light");

/** Tells whether the page is light or dark, for colors that you choose yourself. */
export function usePageTheme(): "light" | "dark" {
  return useSyncExternalStore(watchBody, bodyTheme, () => "light");
}

/**
 * Gives the chart its look, with the background, text color, and series colors that fit where it stands.
 * CSS variables such as `--kvick-series-0` change single ones.
 */
export function useSurroundingColors(
  ref: RefObject<HTMLElement | null>,
  chart: { readonly setBaseTheme: (theme: ChartBaseTheme | undefined) => void },
  /** How many colors the chart can use at once. */
  colorCount: number,
  /** Anything else that changes the colors of the element. */
  ...dependencies: readonly [theme: string | undefined, className: string | undefined]
): void {
  const applied = useRef<{ chart: unknown; key: string }>(undefined);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const apply = () => {
      const { css, dark } = backgroundOf(element);
      const style = getComputedStyle(element);
      // The stylesheet mixes borders and quiet text from these two.
      for (const [name, value] of [["--kvick-ground", css], ["--kvick-ink", style.color]] as const) {
        if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
      }
      const look = kvickTheme[dark ? "dark" : "light"];
      const palette = look.palette!;
      const length = Math.min(largestPalette, Math.max(palette.length, colorCount));
      const own = Array.from({ length }, (_, index) =>
        style.getPropertyValue(`--kvick-series-${index}`).trim() ? `var(--kvick-series-${index})` : undefined);
      const [background, grid, axis, ...series] = colorsFromCss([
        css,
        "var(--kvick-grid-color, color-mix(in srgb, var(--kvick-ink) 10%, var(--kvick-ground)))",
        "var(--kvick-axis-color, color-mix(in srgb, var(--kvick-ink) 22%, var(--kvick-ground)))",
        ...own.filter((value) => value !== undefined),
      ], element);
      let next = 0;
      const theme: ChartBaseTheme = {
        ...look,
        background,
        grid: { ...look.grid, color: grid },
        axisLine: { color: axis },
        palette: own.map((value, index) => (value ? series[next++]! : palette[index % palette.length]!)),
      };
      const key = JSON.stringify(theme);
      if (applied.current?.chart === chart && applied.current.key === key) return;
      applied.current = { chart, key };
      chart.setBaseTheme(theme);
    };
    apply();
    return watchPage(element, apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, chart, colorCount, ...dependencies]);
}
