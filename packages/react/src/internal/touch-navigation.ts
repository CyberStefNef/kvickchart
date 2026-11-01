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
  readonly mode: TouchNavigationMode;
  readonly horizontalPan: boolean;
  readonly inspect?: (point: InteractionPoint) => void;
  readonly dismissInspection?: () => void;
  readonly start: (gesture: TouchNavigationGesture) => boolean;
  readonly move: (gesture: TouchNavigationGesture) => void;
  readonly end: (gesture?: TouchNavigationGesture) => void;
};

/** Arbitrate native page scrolling before claiming chart gestures. */
export function useTouchNavigation(options: TouchNavigationOptions): void {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const element = options.elementRef.current;
    if (!element) return;
    let origin: InteractionPoint | undefined;
    let distance = 0;
    let gesture: TouchNavigationGesture | undefined;
    let active = false;
    let moved = false;
    let finished = false;
    let ids: number[] = [];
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
    const touchesFor = (event: TouchEvent) => Array.from(event.touches).filter((touch) => ids.includes(touch.identifier));
    const start = (event: TouchEvent) => {
      if (event.defaultPrevented) return;
      const touches = Array.from(event.touches).filter((touch) => element.contains(touch.target as Node));
      if (touches.length === 0) return;
      if (event.touches.length === 1) {
        ids = [touches[0]!.identifier];
        origin = point(touches[0]!);
        distance = 0;
        active = moved = finished = false;
        gesture = undefined;
      } else if (touches.length === 2 && latest.current.mode && !finished) {
        if (active) latest.current.end(gesture);
        ids = touches.map((touch) => touch.identifier);
        const next = geometry(touches);
        origin = next.center;
        distance = next.distance;
        moved = true;
        gesture = { contacts: 2, startPoint: origin, point: origin, scale: 1 };
        active = distance > 0 && latest.current.start(gesture);
        if (active) event.preventDefault();
      } else {
        if (active) latest.current.end(gesture);
        active = false;
        moved = finished = true;
      }
    };
    const move = (event: TouchEvent) => {
      if (!origin || finished) return;
      const touches = touchesFor(event);
      if (touches.length !== ids.length || touches.length === 0) return;
      const next = geometry(touches);
      const dx = next.center.x - origin.x, dy = next.center.y - origin.y;
      if (!moved && Math.hypot(dx, dy) >= 4) {
        moved = true;
        latest.current.dismissInspection?.();
      }
      const updated = {
        contacts: ids.length as 1 | 2,
        startPoint: origin,
        point: next.center,
        scale: distance > 0 && next.distance > 0 ? distance / next.distance : 1,
      };
      if (!active && ids.length === 1 && moved) {
        if (!latest.current.mode || (latest.current.mode === "cooperative" && (!latest.current.horizontalPan || Math.abs(dx) <= Math.abs(dy)))) {
          finished = true;
          return;
        }
        active = latest.current.start({ ...updated, point: origin });
      }
      if (!active) return;
      event.preventDefault();
      gesture = updated;
      latest.current.move(updated);
    };
    const end = (event: TouchEvent) => {
      if (!Array.from(event.changedTouches).some((touch) => ids.includes(touch.identifier))) return;
      if (active) {
        event.preventDefault();
        latest.current.end(event.type === "touchcancel" ? undefined : gesture);
      } else if (event.type !== "touchcancel" && origin && !moved && !finished) {
        const touch = Array.from(event.changedTouches).find((touch) => touch.identifier === ids[0]);
        if (touch && latest.current.inspect) {
          event.preventDefault();
          latest.current.inspect(point(touch));
        }
      }
      active = false;
      finished = true;
      if (event.touches.length === 0) origin = undefined;
    };
    element.addEventListener("touchstart", start, { passive: false });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end, { passive: false });
    element.addEventListener("touchcancel", end, { passive: false });
    return () => {
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
      if (active) latest.current.end();
    };
  }, [options.elementRef, options.generation]);
}
