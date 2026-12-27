import { createElement, type RefCallback } from "react";
import { expect, test, vi } from "vite-plus/test";
import { composeRefs, slotElement } from "../src/internal/slot";

test("asChild composes classes, styles and cancelable handlers", () => {
  const calls: string[] = [];
  const child = createElement("button", {
    className: "child",
    style: { color: "blue" },
    onClick: (event: { defaultPrevented: boolean }) => {
      calls.push("child");
      event.defaultPrevented = true;
    },
  });
  const element = slotElement(
    child,
    {
      className: "primitive",
      style: { color: "red", display: "block" },
      onClick: () => calls.push("primitive"),
      "aria-label": "Zoom",
    },
    null,
  );
  expect(element.props.className).toBe("primitive child");
  expect(element.props.style).toEqual({ color: "blue", display: "block" });
  expect(element.props["aria-label"]).toBe("Zoom");
  element.props.onClick({ defaultPrevented: false });
  expect(calls).toEqual(["child"]);
  const uncanceled = slotElement(
    createElement("button", { onClick: () => calls.push("child") }),
    { onClick: () => calls.push("primitive") },
    null,
  );
  uncanceled.props.onClick({ defaultPrevented: false });
  expect(calls).toEqual(["child", "child", "primitive"]);
});

test("asChild preserves both refs and React 19 cleanup behavior", () => {
  const cleanup = vi.fn();
  const childRef = vi.fn(() => cleanup);
  const parentRef = { current: null as HTMLElement | null };
  const node = {} as HTMLElement;
  const element = slotElement(
    createElement("button", { ref: childRef }),
    {},
    parentRef,
  );
  const unmount = element.props.ref(node);
  expect(parentRef.current).toBe(node);
  expect(childRef).toHaveBeenCalledWith(node);
  unmount();
  expect(parentRef.current).toBeNull();
  expect(cleanup).toHaveBeenCalledOnce();
  expect(childRef).toHaveBeenCalledOnce();
  const legacy = vi.fn();
  const release = (composeRefs(legacy) as RefCallback<HTMLElement>)(node);
  if (typeof release === "function") release();
  expect(legacy).toHaveBeenLastCalledWith(null);
});
