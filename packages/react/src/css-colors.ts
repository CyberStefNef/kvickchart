import { useLayoutEffect, useState, type RefObject } from "react";
import type { Color } from "@kvickchart/core";
import { colorsFromCss } from "@kvickchart/wasm-renderer";
import { watchPage } from "./kvick-chart/page-theme.ts";
export { colorsFromCss, themeFromCss } from "@kvickchart/wasm-renderer";

/** Resolve a palette on mount and when the page switches its colors, as `KvickChart` does. */
export function useCssColors(values: readonly string[], scope?: RefObject<Element | null>): readonly Color[] | undefined {
  const [colors, setColors] = useState<readonly Color[]>();
  useLayoutEffect(() => {
    const element = scope?.current ?? document.documentElement;
    const resolve = () => {
      const next = colorsFromCss(values, element);
      setColors(previous => previous?.length === next.length && previous.every((color, i) => color.every((channel, j) => channel === next[i]![j])) ? previous : next);
    };
    resolve();
    return watchPage(element, resolve);
  }, [values, scope]);
  return colors;
}
