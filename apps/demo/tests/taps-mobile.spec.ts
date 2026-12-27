import { expect, test } from "@playwright/test";
import { collectErrors, span } from "./charts";
import { openTouch, preview, reading, resetByDoubleTap, tapAt, useTool, type Point } from "./fingers";

// These run in WebKit too, the engine of every browser on an iPhone. It takes real taps, but tests
// cannot move real fingers there: those events only reach the chart, so nothing here scrolls.
test("taps and moving fingers reach a chart on an iPhone", async ({ page }) => {
  const errors = collectErrors(page);
  const { root, at, view } = await openTouch(page);
  const start = (await view()).x;
  const canvas = root.locator("canvas").first();
  const move = async (steps: readonly (readonly Point[])[], rest = 0) => {
    const fingers = (points: readonly Point[]) => points.map(({ x, y }, identifier) => ({ identifier, clientX: x, clientY: y }));
    for (const [index, points] of steps.entries()) {
      const touches = fingers(points);
      await canvas.dispatchEvent(index ? "touchmove" : "touchstart", { touches, targetTouches: touches, changedTouches: touches });
      if (!index && rest) await page.waitForTimeout(rest);
    }
    await canvas.dispatchEvent("touchend", { touches: [], targetTouches: [], changedTouches: fingers(steps[steps.length - 1]!) });
  };

  // Far from the next tap on the plot. A fast computer would make a double tap of the two.
  await tapAt(page, await at(0.6, 0.5));
  await expect(reading(root)).toBeVisible();
  await page.getByRole("heading").tap();
  await expect(root.locator('[data-slot="kvick-chart-tooltip"]')).toHaveCount(0);

  await useTool(root, "select", "x");
  await tapAt(page, await at(0.25, 0.5));
  await expect(preview(root)).toHaveCount(1);
  await tapAt(page, await at(0.75, 0.5));
  await expect.poll(async () => (await view()).intervals.length).toBe(1);

  const { x, y } = await at(0.5, 0.5);
  await move([[{ x: x - 40, y }, { x: x + 40, y }], [{ x: x - 80, y }, { x: x + 80, y }]]);
  await expect.poll(async () => span((await view()).x) / span(start)).toBeCloseTo(0.5, 1);
  await resetByDoubleTap(page, { x, y }, async () => (await view()).x, start);

  await useTool(root, "zoom", "xy");
  await move([[await at(0.25, 0.25)], [await at(0.5, 0.5)], [await at(0.75, 0.75)]]);
  await expect.poll(async () => span((await view()).x) / span(start)).toBeCloseTo(0.5, 1);

  await useTool(root, "pan");
  await move([[await at(0.2, 0.5)], [await at(0.7, 0.4)]], 500);
  await expect(reading(root)).toBeVisible();
  expect(errors).toEqual([]);
});
