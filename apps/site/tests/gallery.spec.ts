import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { readBlocks } from "../build/markdown.ts";
import { collectErrors, openBlock } from "./charts.ts";

const { version } = JSON.parse(readFileSync(new URL("../../../packages/react/package.json", import.meta.url), "utf8"));
const kinds = readBlocks().map((block) => block.kind);
// The basic chart has no picture of its own, so the charts page leaves it out.
const shownKinds = kinds.filter((kind) => kind !== "basic");
// These two have their own tests below.
const plainKinds = shownKinds.filter((kind) => !["signals", "remote"].includes(kind));

test("every block can be installed with its dependencies", async ({ request }) => {
  expect(kinds).toHaveLength(22);
  for (const kind of kinds) {
    const response = await request.get(`/r/kvick-chart-${kind}.json`);
    expect(response.ok(), kind).toBe(true);
    const item = await response.json();
    expect(item.registryDependencies ?? [], kind).toEqual([]);
    expect(item.dependencies).toContain(`@kvickchart/react@${version}`);
    expect(item.files.map((file: { target: string }) => file.target).sort())
      .toEqual([`components/kvick-chart-${kind}.tsx`]);
    expect(item.files.every((file: { content: string }) => !file.content.includes("../../"))).toBe(true);
  }
});

const parts = 3;
for (let part = 0; part < parts; part++) {
  test(`every block draws, can be inspected, and fits a phone (${part + 1}/${parts})`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/docs/charts/");
    for (const kind of plainKinds.filter((_, index) => index % parts === part)) {
      const { block, chart, canvas } = await openBlock(page, kind);
      await canvas.focus();
      await page.keyboard.press("Enter");
      await expect(chart.getByRole("tooltip"), kind).toBeVisible();
      if (kind === "interval") {
        await expect(chart.getByRole("tooltip")).toContainText("Start");
        await expect(chart.getByRole("tooltip")).toContainText("End");
      }
      await page.keyboard.press("Escape");
      const layout = await block.evaluate((element) => {
        const frame = element.getBoundingClientRect();
        const clippedLabels = [...element.querySelectorAll(".kvick-axis-tick-label")].filter((label) => {
          const range = document.createRange();
          range.selectNodeContents(label);
          const text = range.getBoundingClientRect();
          return text.left < frame.left || text.right > frame.right;
        }).map((label) => label.textContent);
        return { overflow: element.scrollWidth - element.clientWidth, clippedLabels };
      });
      expect(layout.overflow, kind).toBeLessThanOrEqual(1);
      expect(layout.clippedLabels, kind).toEqual([]);
      await block.screenshot({ path: test.info().outputPath(`${kind}.png`) });
    }
    expect(errors).toEqual([]);
  });
}

test("charts scrolled out of reach are removed and drawn again on return", async ({ page }) => {
  await page.goto("/docs/charts/");
  for (const kind of shownKinds) await openBlock(page, kind);
  await expect.poll(() => page.locator("[data-block] canvas").count()).toBeLessThanOrEqual(10);
  await openBlock(page, "line");
});

test("the wind rose fits a phone and follows the documentation theme", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/docs/charts/");
  const example = page.locator('[data-example="wind-rose.tsx"]');
  await example.scrollIntoViewIfNeeded();
  const chart = example.locator('[data-render-status="rendered"]');
  await expect(chart).toBeVisible();
  const ticks = chart.locator("[data-polar] .kvick-axis-tick-label");
  await expect(ticks).toHaveText(["N", "NE", "E", "SE", "S", "SW", "W", "NW", "10%", "20%", "30%", "40%"]);
  const ground = () => chart.evaluate((element) => element.style.getPropertyValue("--kvick-ground"));
  const surface = () => example.evaluate((element) => getComputedStyle(element).backgroundColor);
  const dark = await surface();
  await expect.poll(ground).toBe(dark);
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  const light = await surface();
  expect(light).not.toBe(dark);
  await expect.poll(ground).toBe(light);
  const bounds = (await chart.boundingBox())!;
  for (const tick of await ticks.all()) {
    const label = (await tick.boundingBox())!;
    expect(label.x).toBeGreaterThanOrEqual(bounds.x);
    expect(label.x + label.width).toBeLessThanOrEqual(bounds.x + bounds.width);
  }
});

test("a chart whose code does not load says so, and tries again on return", async ({ page }) => {
  let blocked = true;
  await page.route(/kvick-chart-line-.*\.js$/, (route) => (blocked ? route.abort() : route.continue()));
  await page.goto("/docs/charts/");
  const block = page.locator('[data-block="line"]');
  await block.scrollIntoViewIfNeeded();
  await expect(block.getByRole("alert")).toContainText("This chart could not start");
  blocked = false;
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(block).not.toBeInViewport();
  await openBlock(page, "line");
});

test("a chart opens its help and data table from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs/charts/");
  const { block, canvas } = await openBlock(page, "line");
  await canvas.focus();
  await page.keyboard.press("?");
  await expect(block.getByRole("dialog", { name: "Chart keyboard help" })).toBeVisible();
  await block.getByRole("button", { name: "Close help" }).click();
  await expect(block.getByRole("toolbar")).toHaveCount(0);
  await page.keyboard.press("Shift+Enter");
  await expect(block.getByRole("table")).toBeVisible();
  await block.getByRole("button", { name: "Close", exact: true }).click();
  await expect(canvas).toBeFocused();
});

test("623 signals can be searched, isolated, restored, and read", async ({ page }) => {
  await page.goto("/docs/charts/");
  const { block, chart, canvas } = await openBlock(page, "signals");
  await block.getByRole("button", { name: "Series", exact: true }).click();
  await expect(block.getByRole("checkbox")).toHaveCount(20);
  await block.getByRole("searchbox").fill("signal-400");
  await expect(block.getByRole("checkbox")).toHaveCount(1);
  await block.getByRole("button", { name: "Isolate signal-400" }).click();
  await expect(block.getByRole("button", { name: "Restore visibility" })).toBeEnabled();
  await block.getByRole("button", { name: "Restore visibility" }).click();
  await expect(block.getByRole("button", { name: "Restore visibility" })).toBeDisabled();
  await block.getByRole("button", { name: "Close series" }).click();

  await canvas.scrollIntoViewIfNeeded();
  await canvas.focus();
  const pages = block.locator('[data-slot="kvick-chart-reading-pages"]');
  let nudge = 0;
  // A chart that is still settling drops its reading.
  await expect(async () => {
    nudge = 1 - nudge;
    const plot = (await block.locator('[data-slot="kvick-chart-frame-plot"]').boundingBox())!;
    await page.mouse.move(plot.x + plot.width / 2 + nudge, plot.y + plot.height / 2);
    await expect(pages).toHaveText("Readings 1–12 of 623", { timeout: 10_000 });
  }).toPass({ timeout: 40_000 });
  await canvas.press("p");
  await expect(chart.locator('[data-pinned="true"]')).toHaveCount(0);
  await expect(pages.getByRole("button")).toHaveCount(0);
});

test("the remote chart can retry after a failed download", async ({ page }) => {
  let requests = 0;
  await page.route("**/examples/signal.columns", async (route) => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: "Temporarily unavailable" });
    else await route.continue();
  });
  await page.goto("/docs/charts/");
  const block = page.locator('[data-block="remote"]');
  await block.scrollIntoViewIfNeeded();
  const retry = block.getByRole("button", { name: "Try again" });
  // Its only border is a shadow, in a color that must be known without a chart.
  await expect(retry).not.toHaveCSS("box-shadow", "none");
  await retry.click();
  const { canvas } = await openBlock(page, "remote");
  await canvas.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(block.getByText(/720 observations loaded/)).toBeVisible();
  expect(requests).toBe(2);
  await block.getByRole("button", { name: "Close", exact: true }).click();
  await expect(canvas).toBeFocused();
});
