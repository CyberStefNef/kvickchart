import { expect, test } from "vite-plus/test";
import { interval } from "./statistics.mjs";

const around = (center: number) => Array.from({ length: 15 }, (_, i) => center + (i - 7) / 1000);

test("finds the median, also when something disturbed a few rounds", () => {
  const quiet = interval(around(1));
  expect(quiet.middle).toBeCloseTo(1);
  const disturbed = interval([...around(1).slice(0, 13), 9, 20]);
  expect(disturbed.high).toBeLessThan(1.05);
  expect(quiet.low).toBeLessThan(1);
});

test("tells a slower build from noise", () => {
  expect(interval(around(1.1)).low).toBeGreaterThan(1.05);
  // Half of the rounds look bad. That is no evidence.
  expect(interval([...around(1).slice(0, 8), ...around(1.5).slice(0, 7)]).low).toBeLessThan(1.05);
});

test("does not guess from a few rounds", () => {
  expect(() => interval([1, 1, 1, 1, 1, 1, 1])).toThrow("at least 8");
});
