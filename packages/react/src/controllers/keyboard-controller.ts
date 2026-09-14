import type { KvickChartInteractionMode } from "./interaction-controller.ts";

export type KeyboardInteractionEvent = {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
};

export type KvickChartKeyboardAction =
  | { readonly type: "enter-explore" }
  | { readonly type: "exit-explore" }
  | { readonly type: "view-data" }
  | { readonly type: "help" }
  | { readonly type: "toggle-pin" }
  | {
      readonly type: "navigate";
      readonly direction:
        | "previous-x"
        | "next-x"
        | "previous-series"
        | "next-series"
        | "first"
        | "last";
      readonly step?: number;
    }
  | {
      readonly type: "zoom";
      readonly deltaY: number;
      readonly mode: KvickChartInteractionMode;
    }
  | {
      readonly type: "pan";
      readonly dx: number;
      readonly dy: number;
      readonly mode: KvickChartInteractionMode;
    }
  | {
      readonly type: "reset";
      readonly mode: KvickChartInteractionMode;
    }
  | { readonly type: "select" };

export function keyboardAction(
  event: KeyboardInteractionEvent,
  options: {
    readonly exploring: boolean;
    readonly pageStep: number;
    readonly panStep: number;
    readonly zoomDelta: number;
  },
): KvickChartKeyboardAction | undefined {
  if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
    return { type: "help" };
  }
  if (event.key === "Enter" && event.shiftKey) {
    return { type: "view-data" };
  }
  if (
    event.key.toLowerCase() === "p" &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    return { type: "toggle-pin" };
  }
  if (!options.exploring) {
    if (event.key === "Enter") {
      return { type: "enter-explore" };
    }
    return undefined;
  }
  if (event.key === "Escape") {
    return { type: "exit-explore" };
  }

  const viewportModifier = event.ctrlKey || event.metaKey;
  if (viewportModifier && event.key.startsWith("Arrow")) {
    const both = event.shiftKey;
    switch (event.key) {
      case "ArrowLeft":
        return {
          type: "pan",
          dx: options.panStep,
          dy: 0,
          mode: both ? "xy" : "x",
        };
      case "ArrowRight":
        return {
          type: "pan",
          dx: -options.panStep,
          dy: 0,
          mode: both ? "xy" : "x",
        };
      case "ArrowUp":
        return {
          type: "pan",
          dx: 0,
          dy: options.panStep,
          mode: both ? "xy" : "y",
        };
      case "ArrowDown":
        return {
          type: "pan",
          dx: 0,
          dy: -options.panStep,
          mode: both ? "xy" : "y",
        };
    }
  }

  switch (event.key) {
    case "ArrowLeft":
      return { type: "navigate", direction: "previous-x" };
    case "ArrowRight":
      return { type: "navigate", direction: "next-x" };
    case "ArrowUp":
      return { type: "navigate", direction: "previous-series" };
    case "ArrowDown":
      return { type: "navigate", direction: "next-series" };
    case "Home":
      return { type: "navigate", direction: "first" };
    case "End":
      return { type: "navigate", direction: "last" };
    case "PageUp":
      return {
        type: "navigate",
        direction: "previous-x",
        step: Math.max(1, Math.floor(options.pageStep)),
      };
    case "PageDown":
      return {
        type: "navigate",
        direction: "next-x",
        step: Math.max(1, Math.floor(options.pageStep)),
      };
    case "+":
    case "=":
      return {
        type: "zoom",
        deltaY: -Math.abs(options.zoomDelta),
        mode: keyboardAxisMode(event, "x"),
      };
    case "-":
    case "_":
      return {
        type: "zoom",
        deltaY: Math.abs(options.zoomDelta),
        mode: keyboardAxisMode(event, "x"),
      };
    case "0":
      return {
        type: "reset",
        mode: keyboardAxisMode(event, "xy"),
      };
    case "Enter":
    case " ":
    case "Spacebar":
      return { type: "select" };
    default:
      return undefined;
  }
}

function keyboardAxisMode(
  event: Pick<KeyboardInteractionEvent, "altKey" | "shiftKey">,
  fallback: KvickChartInteractionMode,
): KvickChartInteractionMode {
  if (event.shiftKey) {
    return "xy";
  }
  if (event.altKey) {
    return "y";
  }
  return fallback;
}
