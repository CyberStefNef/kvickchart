import { useLayoutEffect, useState, type RefObject } from "react";
import type { Color } from "@kvickchart/core";
import { colorsFromCss } from "@kvickchart/wasm-renderer";
export { colorsFromCss, themeFromCss } from "@kvickchart/wasm-renderer";

/** Resolve a palette on mount and when ancestor theme classes or inline variables change. */
export function useCssColors(values: readonly string[], scope?: RefObject<Element | null>): readonly Color[] | undefined {
  const [colors, setColors] = useState<readonly Color[]>();
  useLayoutEffect(() => {
    const element = scope?.current ?? document.documentElement;
    const resolve = () => {
      const next = colorsFromCss(values, element);
      setColors(previous => previous?.length === next.length && previous.every((color, i) => color.every((channel, j) => channel === next[i]![j])) ? previous : next);
    };
    resolve();
    const observer = new MutationObserver(resolve);
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      observer.observe(ancestor, { attributes: true, attributeFilter: ["class", "style"] });
    }
    return () => observer.disconnect();
  }, [values, scope]);
  return colors;
}
