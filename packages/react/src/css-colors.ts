import { useLayoutEffect, useState, type RefObject } from "react";
import { colorFromHex, type Color } from "@kvickchart/core";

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
