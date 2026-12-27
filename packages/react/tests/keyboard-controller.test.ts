import { describe, expect, test } from "vite-plus/test";

import { keyboardAction } from "../src/controllers/keyboard-controller";

const options = {
  exploring: true,
  pageStep: 25,
  panStep: 48,
  pinning: true,
  zoomDelta: 120,
};

function key(
  value: string,
  modifiers: Partial<{
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
  }> = {},
) {
  return {
    key: value,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...modifiers,
  };
}

describe("keyboard interaction controller", () => {
  test("maps data navigation and selection keys", () => {
    expect(keyboardAction(key("ArrowLeft"), options)).toEqual({
      type: "navigate",
      direction: "previous-x",
    });
    expect(keyboardAction(key("ArrowDown"), options)).toEqual({
      type: "navigate",
      direction: "next-series",
    });
    expect(keyboardAction(key("PageDown"), options)).toEqual({
      type: "navigate",
      direction: "next-x",
      step: 25,
    });
    expect(keyboardAction(key("Enter"), options)).toEqual({ type: "select" });
    expect(keyboardAction(key("Enter", { shiftKey: true }), options)).toEqual({
      type: "view-data",
    });
    expect(keyboardAction(key("p"), options)).toEqual({ type: "toggle-pin" });
    expect(keyboardAction(key(" "), options)).toEqual({ type: "select" });
    expect(keyboardAction(key("Escape"), options)).toEqual({ type: "exit-explore" });
  });

  test("requires deliberate chart exploration before consuming navigation keys", () => {
    const inactive = { ...options, exploring: false };

    expect(keyboardAction(key("ArrowRight"), inactive)).toBeUndefined();
    expect(keyboardAction(key("Enter"), inactive)).toEqual({
      type: "enter-explore",
    });
    expect(keyboardAction(key("Enter", { shiftKey: true }), inactive)).toEqual({
      type: "view-data",
    });
    expect(keyboardAction(key("?"), inactive)).toEqual({ type: "help" });
    expect(keyboardAction(key("p"), inactive)).toEqual({ type: "toggle-pin" });
    expect(keyboardAction(key("p"), { ...options, pinning: false })).toBeUndefined();
  });

  test("maps zoom axis modifiers and viewport panning", () => {
    expect(keyboardAction(key("+"), options)).toEqual({
      type: "zoom",
      deltaY: -120,
      mode: "x",
    });
    expect(keyboardAction(key("-", { altKey: true }), options)).toEqual({
      type: "zoom",
      deltaY: 120,
      mode: "y",
    });
    expect(keyboardAction(key("+", { shiftKey: true }), options)).toEqual({
      type: "zoom",
      deltaY: -120,
      mode: "xy",
    });
    expect(keyboardAction(key("ArrowRight", { ctrlKey: true }), options)).toEqual({
      type: "pan",
      dx: -48,
      dy: 0,
      mode: "x",
    });
    expect(
      keyboardAction(key("ArrowUp", { metaKey: true, shiftKey: true }), options),
    ).toEqual({
      type: "pan",
      dx: 0,
      dy: 48,
      mode: "xy",
    });
  });
});
