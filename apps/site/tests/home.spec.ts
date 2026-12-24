import { expect, test } from "@playwright/test";
import { RESIDENT_POINTS } from "../src/home/telemetry.ts";
import { collectErrors, coloredPixels } from "./charts.ts";

const formatCount = (value: number) => new Intl.NumberFormat("en-US").format(value);

test("the homepage draws its live chart, which can be panned, read, and extended", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute("href", "/docs/");

  // The still picture is part of the page, so the chart has its shape before any code loads.
  await expect(page.locator(".stage-poster path").first()).toBeAttached();
  const stage = page.locator(".stage-chart");
  await stage.scrollIntoViewIfNeeded();
  await expect(stage).toHaveAttribute("data-render-status", "rendered", { timeout: 60_000 });
  await expect(stage.locator('[data-slot="kvick-chart-status"]')).toHaveCount(0);
  await expect(page.locator(".stage-poster")).toHaveAttribute("data-hidden", "");
  // The marks themselves, not just a ready status and an empty canvas.
  await expect(page.locator(".stage-poster")).toBeHidden();
  await expect.poll(() => coloredPixels(page, stage.locator("canvas")), { timeout: 30_000 }).toBeGreaterThan(5000);
  await page.screenshot({ path: test.info().outputPath("home.png") });

  const readout = page.locator(".stage-readout");
  const value = (label: string) => readout.locator("div", { hasText: label }).locator("dd");
  await expect(value("points loaded")).toHaveText(formatCount(RESIDENT_POINTS));
  await expect(value("points in view")).not.toHaveText("—");
  await expect(value("frames per second")).not.toHaveText("—");

  const axis = page.locator(".kvick-axis-ticks-bottom").first();
  const before = await axis.innerText();
  const box = (await stage.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3, { steps: 12 });
  await page.mouse.up();
  await expect(axis).not.toHaveText(before);

  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3);
  await expect(page.locator('[data-slot="kvick-chart-tooltip"]')).toContainText("°C");
  await expect(page.locator(".stage-legend button")).toHaveCount(5);

  await page.locator(".stage-add").click();
  await expect(value("points loaded")).toHaveText(formatCount(RESIDENT_POINTS * 2), { timeout: 60_000 });
  await expect(page.locator(".stage-add")).toBeEnabled();
  expect(errors).toEqual([]);
});

test("the homepage links to every chart in the gallery", async ({ page }) => {
  await page.goto("/");
  const links = page.locator(".kinds a");
  await expect(links).toHaveCount(22);
  const hrefs = await links.evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).hash.slice(1)));
  await page.goto("/docs/charts/");
  for (const id of hrefs) await expect(page.locator(`h2#${id}`)).toHaveCount(1);
});
