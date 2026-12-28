import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type MutableRefObject,
} from "react";
import type { RendererAxisNavigationTarget, RendererAxisNavigationState } from "@kvickchart/core";
import { capturePointer, releasePointerCapture } from "./pointer-capture.ts";
import type { InteractionPoint } from "../controllers/interaction-controller.ts";
import { useTouchNavigation, type TouchNavigationGesture } from "./touch-navigation.ts";

export type AxisNavigationActions = {
  /** Whether a movement of one or two fingers on an axis belongs to the chart. */
  touchTakes: (target: RendererAxisNavigationTarget, contacts: 1 | 2, dx: number, dy: number) => boolean;
  touchStart: (gesture: TouchNavigationGesture, target: RendererAxisNavigationTarget) => boolean;
  touchMove: (gesture: TouchNavigationGesture) => void;
  touchEnd: (gesture?: TouchNavigationGesture) => void;
  feedback: (target: RendererAxisNavigationTarget, state: RendererAxisNavigationState["state"] | null) => void;
  start: (
    target: RendererAxisNavigationTarget,
    point: InteractionPoint,
    pointerId: number,
  ) => boolean;
  move: (pointerId: number, point: InteractionPoint) => void;
  end: (pointerId: number, point?: InteractionPoint) => void;
  wheel: (
    target: RendererAxisNavigationTarget,
    point: InteractionPoint,
    deltaY: number,
    deltaMode: number,
  ) => boolean;
  reset: (target: RendererAxisNavigationTarget, point: InteractionPoint) => boolean;
  key: (target: RendererAxisNavigationTarget, key: string) => boolean;
};

type AxisNavigationOptions = {
  enabled: boolean;
  label: string;
  target: RendererAxisNavigationTarget;
  rootElementRef: MutableRefObject<HTMLDivElement | null>;
  actionsRef: MutableRefObject<{ readonly axis?: AxisNavigationActions }>;
  props: HTMLAttributes<HTMLDivElement>;
};

/** Axis DOM events feed the surface's existing pan/wheel proposal queue. */
export function useAxisNavigation({
  enabled,
  label,
  target,
  rootElementRef,
  actionsRef,
  props,
}: AxisNavigationOptions) {
  const ref = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | undefined>(undefined);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  useTouchNavigation({
    elementRef: ref, rootElementRef,
    takes: (contacts, dx, dy) => enabled && (actionsRef.current.axis?.touchTakes(target, contacts, dx, dy) ?? false),
    doubleTap: (position) => enabled && (actionsRef.current.axis?.reset(target, position) ?? false),
    start: (gesture) => {
      const accepted = actionsRef.current.axis?.touchStart(gesture, target) ?? false;
      if (accepted) { setDragging(true); setHovered(false); setFocused(false); }
      return accepted;
    },
    move: (gesture) => actionsRef.current.axis?.touchMove(gesture),
    end: (gesture) => { actionsRef.current.axis?.touchEnd(gesture); setDragging(false); },
  });
  const point = (event: { clientX: number; clientY: number }): InteractionPoint => {
    const bounds = rootElementRef.current?.getBoundingClientRect();
    return { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) };
  };
  const finish = (position?: InteractionPoint) => {
    const pointerId = pointerIdRef.current;
    if (pointerId === undefined) return;
    pointerIdRef.current = undefined;
    actionsRef.current.axis?.end(pointerId, position);
    setDragging(false);
    if (ref.current) releasePointerCapture(ref.current, pointerId);
  };
  useEffect(() => {
    const lane = ref.current;
    if (!enabled || !lane) return;
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return;
      if (actionsRef.current.axis?.wheel(target, point(event), event.deltaY, event.deltaMode)) {
        event.preventDefault();
      }
    };
    lane.addEventListener("wheel", wheel, { passive: false });
    return () => {
      lane.removeEventListener("wheel", wheel);
      const pointerId = pointerIdRef.current;
      if (pointerId !== undefined) {
        pointerIdRef.current = undefined;
        setDragging(false);
        actionsRef.current.axis?.end(pointerId);
        releasePointerCapture(lane, pointerId);
      }
    };
  }, [enabled, target.axisId, target.paneId, actionsRef, rootElementRef]);
  const navigationProps: HTMLAttributes<HTMLDivElement> = {
    ...props,
    tabIndex: props.tabIndex ?? (enabled ? 0 : undefined),
    role: props.role ?? (enabled ? "group" : undefined),
    "aria-label": props["aria-label"] ?? (enabled ? `${label} axis` : undefined),
    "aria-description":
      props["aria-description"] ??
      (enabled
        ? "Drag to pan. Scroll or pinch to zoom. Double-click or press 0 to reset. Arrow keys pan; plus and minus zoom."
        : undefined),
    "aria-keyshortcuts":
      props["aria-keyshortcuts"] ??
      (enabled ? "ArrowLeft ArrowRight ArrowUp ArrowDown + - 0 Escape" : undefined),
    onFocus: (event) => {
      props.onFocus?.(event);
      if (!event.defaultPrevented) setFocused(pointerIdRef.current === undefined);
    },
    onBlur: (event) => {
      props.onBlur?.(event);
      setFocused(false);
      finish();
    },
    onPointerEnter: (event) => {
      props.onPointerEnter?.(event);
      if (!event.defaultPrevented && event.pointerType !== "touch") setHovered(true);
    },
    onPointerLeave: (event) => {
      props.onPointerLeave?.(event);
      if (!event.defaultPrevented) setHovered(false);
    },
    onPointerDown: (event) => {
      props.onPointerDown?.(event);
      if (event.pointerType === "touch") return;
      if (
        !enabled ||
        event.defaultPrevented ||
        !event.isPrimary ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (!actionsRef.current.axis?.start(target, point(event), event.pointerId)) return;
      pointerIdRef.current = event.pointerId;
      setDragging(true);
      setFocused(false);
      event.currentTarget.focus({ preventScroll: true, focusVisible: false });
      capturePointer(event.currentTarget, event.pointerId);
      event.preventDefault();
    },
    onPointerMove: (event) => {
      props.onPointerMove?.(event);
      if (event.defaultPrevented || event.pointerId !== pointerIdRef.current) return;
      actionsRef.current.axis?.move(event.pointerId, point(event));
      event.preventDefault();
    },
    onPointerUp: (event) => {
      props.onPointerUp?.(event);
      if (event.pointerId !== pointerIdRef.current) return;
      finish(event.defaultPrevented ? undefined : point(event));
      event.preventDefault();
    },
    onPointerCancel: (event) => {
      props.onPointerCancel?.(event);
      if (event.pointerId === pointerIdRef.current) finish();
    },
    onLostPointerCapture: (event) => {
      props.onLostPointerCapture?.(event);
      if (event.pointerId === pointerIdRef.current) finish();
    },
    onDoubleClick: (event) => {
      props.onDoubleClick?.(event);
      if (
        enabled &&
        !event.defaultPrevented &&
        actionsRef.current.axis?.reset(target, point(event))
      )
        event.preventDefault();
    },
    onKeyDown: (event) => {
      props.onKeyDown?.(event);
      if (!enabled || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey)
        return;
      if (event.key === "Escape" && pointerIdRef.current !== undefined) {
        finish();
        event.preventDefault();
      } else if (actionsRef.current.axis?.key(target, event.key)) event.preventDefault();
    },
  };
  const active = hovered || focused || dragging;
  useEffect(() => {
    actionsRef.current.axis?.feedback(
      target,
      enabled && active ? (dragging ? "active" : "hover") : null,
    );
  }, [enabled, active, dragging, target.axisId, target.paneId, actionsRef]);
  useEffect(
    () => () => actionsRef.current.axis?.feedback(target, null),
    [target.axisId, target.paneId, actionsRef],
  );
  const style: CSSProperties = enabled
    ? {
        pointerEvents: "auto",
        // The gestures above stop the page themselves, and only for what the chart takes.
        touchAction: "manipulation",
        userSelect: "none",
        outline: "none",
      }
    : {};
  return {
    ref,
    props: navigationProps,
    style,
    state: enabled ? (dragging ? "dragging" : active ? "hover" : "idle") : undefined,
  };
}
