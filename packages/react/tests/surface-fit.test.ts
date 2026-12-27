import { expect, test } from "vite-plus/test";
import { surfaceObjectFit } from "../src/internal/surface-fit.ts";

test("fractional CSS boxes do not stretch a one-to-one bitmap", () => {
  expect(surfaceObjectFit(1252, 124.5, 1252, 124)).toBe("none");
  expect(surfaceObjectFit(358.5, 124.5, 358, 124)).toBe("none");
});

test("high-density and GPU-bounded surfaces retain their existing sizing", () => {
  expect(surfaceObjectFit(1252, 124.5, 2504, 248)).toBe("fill");
  expect(surfaceObjectFit(1252, 10000, 1025, 8192)).toBe("fill");
});
