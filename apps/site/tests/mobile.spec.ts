import { expect, test, type Locator } from "@playwright/test";
import { openBlock } from "./charts.ts";

/** Reads the first data point from the mounted chart, so a tap can land on it. */
async function firstPoint(chart: Locator): Promise<{ x: number; y: number }> {
  return chart.evaluate(async (element) => {
    const key = Object.keys(element).find((key) => key.startsWith("__reactFiber$"))!;
    let fiber = (element as any)[key];
    while (fiber && !fiber.memoizedProps?.chart?.renderer) fiber = fiber.return;
    if (!fiber) throw new Error("Mounted chart instance not found");
    const { renderer, resolvedStore } = fiber.memoizedProps.chart;
    let result = await renderer.navigatePick({ direction: "first" });
    for (let attempt = 0; attempt < 32 && result.status === "ok" && result.value.active; attempt++) {
      const { canvasX: x, canvasY: y, paneId, items: [item] } = result.value;
      const plot = resolvedStore.state.renderInput.plotRects.find((rect: any) => rect.paneId === paneId);
      const inside = x > plot.x + 4 && x < plot.x + plot.width - 4 && y > plot.y + 4 && y < plot.y + plot.height - 4;
      if (inside) return { x, y };
      result = await renderer.navigatePick({
        direction: "next-x", current: { seriesId: item.seriesId, index: item.index }, step: 1,
      });
    }
    throw new Error("No data point inside the plot");
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/docs/charts/");
});

test("many signals can be searched, isolated, restored, and read by touch", async ({ page }) => {
  const { block, chart, canvas } = await openBlock(page, "signals");
  await block.getByRole("button", { name: "Series", exact: true }).tap();
  const dialog = block.getByRole("dialog", { name: "Chart series" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("searchbox").fill("signal-004");
  await dialog.getByRole("button", { name: /^Isolate / }).first().tap();
  await expect(dialog.getByRole("button", { name: "Restore visibility" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Restore visibility" }).tap();
  await dialog.getByRole("button", { name: "Close series" }).tap();
  const point = await firstPoint(chart);
  const box = (await canvas.boundingBox())!;
  await page.touchscreen.tap(box.x + point.x, box.y + point.y);
  const reading = block.getByRole("group", { name: "Pinned chart reading" });
  await expect(reading).toBeVisible();
  await reading.getByRole("button", { name: "Next readings" }).tap();
  await expect(reading.locator('[data-slot="kvick-chart-reading-pages"]')).toContainText("13–24");
});

test("a failed remote chart can be loaded again by touch", async ({ page }) => {
  let requests = 0;
  await page.route("**/examples/signal.columns", async (route) => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: "Temporarily unavailable" });
    else await route.continue();
  });
  const block = page.locator('[data-block="remote"]');
  await block.scrollIntoViewIfNeeded();
  await block.getByRole("button", { name: "Try again" }).tap();
  await openBlock(page, "remote");
  expect(requests).toBe(2);
});

test("a button opens the data table without a keyboard", async ({ page }) => {
  const { chart } = await openBlock(page, "line");
  const button = chart.getByRole("button", { name: "View data" });
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(36);
  await button.tap();
  await expect(chart.getByRole("table")).toBeVisible();
  await chart.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(chart.getByRole("table")).toHaveCount(0);
});

test("the data table and help work by touch once they are open", async ({ page }) => {
  // This example has more rows than fit on one page of the table.
  await page.goto("/docs/customize/");
  const block = page.locator('[data-example="weather.tsx"]');
  const canvas = block.locator("canvas");
  await expect(block.locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered");
  await canvas.focus();
  await page.keyboard.press("Shift+Enter");
  const table = block.locator('[data-slot="kvick-chart-data-table"]');
  await expect(table.getByRole("table")).toBeVisible();
  await table.getByRole("button", { name: "Next", exact: true }).tap();
  await expect(table).toContainText("Page 2");
  await table.getByRole("button", { name: "Previous", exact: true }).tap();
  await expect(table).toContainText("Page 1");
  await table.getByRole("button", { name: "Close", exact: true }).tap();
  await canvas.focus();
  await page.keyboard.press("?");
  const help = block.getByRole("dialog", { name: "Chart keyboard help" });
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close help" }).tap();
  await expect(help).toHaveCount(0);
});

test("the menu opens the other guides", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) > 960, "Wide screens show the side navigation.");
  const menu = page.locator(".menu");
  await menu.locator("summary").tap();
  await menu.getByRole("link", { name: "Customize" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Customize" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Python" })).toBeHidden();
});
