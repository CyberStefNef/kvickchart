import { useEffect, useRef, type RefObject } from "react";
import type { InteractionPoint } from "../controllers/interaction-controller.ts";

/** Enable touch gestures, disable them, or reserve one-finger movement for page scrolling. */
export type TouchNavigationMode = boolean | "cooperative";
export type TouchNavigationGesture = {
  readonly contacts: 1 | 2;
  readonly startPoint: InteractionPoint;
  readonly point: InteractionPoint;
  readonly scale: number;
};

type TouchNavigationOptions = {
  readonly elementRef: RefObject<HTMLElement | null>;
  readonly rootElementRef: RefObject<HTMLElement | null>;
  readonly generation?: number;
  /** Whether a movement belongs to the chart. The page scrolls or zooms with the others. */
  readonly takes: (contacts: 1 | 2, dx: number, dy: number) => boolean;
  /** Taps and holds say whether they did something. The browser handles the others. */
  readonly tap?: (point: InteractionPoint) => boolean;
  readonly doubleTap?: (point: InteractionPoint) => boolean;
  readonly hold?: {
    readonly start: (point: InteractionPoint) => boolean;
    readonly move: (point: InteractionPoint) => void;
    readonly end: () => void;
  };
  /** The finger scrolls the page. */
  readonly leave?: () => void;
  readonly start: (gesture: TouchNavigationGesture) => boolean;
  readonly move: (gesture: TouchNavigationGesture) => void;
  /** Without a gesture it was cancelled. `joined` says that a second finger starts another one. */
  readonly end: (gesture?: TouchNavigationGesture, joined?: boolean) => void;
};

/** A finger never stays on one pixel. Browsers start to scroll after about 10. */
const SLOP_PX = 8;
const HOLD_MS = 400;
export const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;

/** Arbitrate native page scrolling before claiming chart gestures. */
export function useTouchNavigation(options: TouchNavigationOptions): void {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const element = options.elementRef.current;
    if (!element) return;
    // `open` until the finger has moved, waited or left; `done` leaves the rest to the browser.
    let phase: "open" | "active" | "hold" | "done" = "done";
    let origin: InteractionPoint = { x: 0, y: 0 };
    let distance = 0;
    let gesture: TouchNavigationGesture | undefined;
    let ids: number[] = [];
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let lastTap: { readonly time: number; readonly point: InteractionPoint } | undefined;
    const point = (touch: Touch): InteractionPoint => {
      const bounds = latest.current.rootElementRef.current?.getBoundingClientRect();
      return { x: touch.clientX - (bounds?.left ?? 0), y: touch.clientY - (bounds?.top ?? 0) };
    };
    const geometry = (touches: Touch[]) => {
      const first = point(touches[0]!);
      if (touches.length === 1) return { center: first, distance: 0 };
      const second = point(touches[1]!);
      return {
        center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
        distance: Math.hypot(second.x - first.x, second.y - first.y),
      };
    };
    const finish = (joined: boolean, result: TouchNavigationGesture | undefined) => {
      clearTimeout(holdTimer);
      if (phase === "active") latest.current.end(result, joined);
      if (phase === "hold") latest.current.hold?.end();
      phase = "done";
    };
    const start = (event: TouchEvent) => {
      if (event.defaultPrevented) return;
      const touches = Array.from(event.touches).filter((touch) => element.contains(touch.target as Node));
      if (touches.length === 0) return;
      finish(true, gesture);
      ids = touches.map((touch) => touch.identifier);
      const next = geometry(touches);
      origin = next.center;
      distance = next.distance;
      gesture = undefined;
      if (event.touches.length === 1) {
        phase = "open";
        holdTimer = setTimeout(() => {
          if (phase === "open" && latest.current.hold?.start(origin)) phase = "hold";
        }, HOLD_MS);
        return;
      }
      lastTap = undefined;
      // The browser cannot be stopped any more once it scrolls.
      if (event.touches.length !== 2 || touches.length !== 2 || !event.cancelable || !latest.current.takes(2, 0, 0)) return;
      gesture = { contacts: 2, startPoint: origin, point: origin, scale: 1 };
      if (distance > 0 && latest.current.start(gesture)) {
        phase = "active";
        event.preventDefault();
      }
    };
    const move = (event: TouchEvent) => {
      if (phase === "done") return;
      const touches = Array.from(event.touches).filter((touch) => ids.includes(touch.identifier));
      if (touches.length !== ids.length) return;
      const next = geometry(touches);
      if (phase === "hold") {
        event.preventDefault();
        latest.current.hold?.move(next.center);
        return;
      }
      if (phase === "open") {
        const dx = next.center.x - origin.x, dy = next.center.y - origin.y;
        if (Math.hypot(dx, dy) < SLOP_PX) return;
        clearTimeout(holdTimer);
        lastTap = undefined;
        phase = "done";
        if (!event.cancelable || !latest.current.takes(1, dx, dy)) return latest.current.leave?.();
        if (!latest.current.start({ contacts: 1, startPoint: origin, point: origin, scale: 1 })) return;
        phase = "active";
      }
      event.preventDefault();
      gesture = {
        contacts: ids.length as 1 | 2,
        startPoint: origin,
        point: next.center,
        scale: distance > 0 && next.distance > 0 ? distance / next.distance : 1,
      };
      latest.current.move(gesture);
    };
    const end = (event: TouchEvent) => {
      const touch = Array.from(event.changedTouches).find((touch) => ids.includes(touch.identifier));
      if (!touch || phase === "done") return;
      const cancelled = event.type === "touchcancel";
      if (phase !== "open") {
        event.preventDefault();
        finish(false, cancelled ? undefined : gesture);
        return;
      }
      finish(false, undefined);
      if (cancelled) return;
      const tapped = point(touch);
      const again = lastTap && event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
        Math.hypot(tapped.x - lastTap.point.x, tapped.y - lastTap.point.y) < DOUBLE_TAP_PX;
      lastTap = again ? undefined : { time: event.timeStamp, point: tapped };
      if ((again && latest.current.doubleTap?.(tapped)) || latest.current.tap?.(tapped)) event.preventDefault();
    };
    // Some phones open a menu for a long press, which would end it.
    const menu = (event: Event) => { if (phase === "hold") event.preventDefault(); };
    element.addEventListener("touchstart", start, { passive: false });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end, { passive: false });
    element.addEventListener("touchcancel", end, { passive: false });
    element.addEventListener("contextmenu", menu);
    return () => {
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
      element.removeEventListener("contextmenu", menu);
      finish(false, undefined);
    };
  }, [options.elementRef, options.generation]);
}
