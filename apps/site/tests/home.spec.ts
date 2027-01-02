import { expect, test } from "@playwright/test";
import { readGuides, sectionsOf } from "../build/markdown.ts";
import { POINTS } from "../src/home/signal.ts";
import { collectErrors, coloredPixels } from "./charts.ts";

const formatCount = (value: number) => new Intl.NumberFormat("en-US").format(value);

test("the homepage draws its live chart, which can be zoomed, dragged, and read", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute("href", "/docs/");

  // The still picture is part of the page, so the chart has its shape before any code loads.
  const poster = page.locator(".hero-poster");
  await expect(poster.locator("path").first()).toBeAttached();
  const chart = page.locator(".hero-chart");
  await expect(chart).toHaveAttribute("data-render-status", "rendered", { timeout: 60_000 });
  await expect(chart.locator('[data-slot="kvick-chart-status"]')).toHaveCount(0);
  // The marks themselves, not just a ready status and an empty canvas.
  await expect(poster).toBeHidden();
  const canvas = chart.locator("canvas");
  await expect.poll(() => coloredPixels(page, canvas), { timeout: 30_000 }).toBeGreaterThan(5000);
  await page.screenshot({ path: test.info().outputPath("home.png") });

  const inView = chart.locator("output");
  await expect(inView).toHaveText(`${formatCount(POINTS)} points in view`);
  await chart.getByRole("button", { name: "Zoom in" }).click();
  const count = async () => Number((await inView.innerText()).replace(/\D/g, ""));
  await expect.poll(count, { timeout: 30_000 }).toBeLessThan(POINTS / 20);

  const axis = page.locator(".kvick-axis-ticks-bottom");
  const before = await axis.innerText();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4, { steps: 12 });
  await page.mouse.up();
  await expect(axis).not.toHaveText(before);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await expect(chart.getByRole("tooltip")).toContainText(/\d\d:\d\d:\d\d/);

  await chart.getByRole("button", { name: "Reset" }).click();
  await expect(inView).toHaveText(`${formatCount(POINTS)} points in view`);
  expect(errors).toEqual([]);
});

test("the homepage links to every chart", async ({ page }) => {
  await page.goto("/");
  const links = page.locator(".kinds a");
  await expect(links).toHaveCount(sectionsOf(readGuides().find((guide) => guide.file === "charts.md")!).length);
  // A tile leads to the page of its chart, or to its heading if it has none.
  for (const link of await links.evaluateAll((all) => all.map((tile) => ({ href: tile.getAttribute("href")!, name: tile.textContent!.trim() })))) {
    await page.goto(link.href, { waitUntil: "domcontentloaded" });
    const { hash } = new URL(page.url());
    await expect(page.locator(hash ? `h2${hash}` : "h1"), link.name).toBeVisible();
  }
});

test("only the keyboard shows a ring around the chart", async ({ page }) => {
  await page.goto("/");
  const chart = page.locator(".hero-chart");
  await expect(chart).toHaveAttribute("data-render-status", "rendered", { timeout: 60_000 });
  await expect(page.locator(".hero-poster")).toBeHidden();
  const canvas = chart.locator("canvas");
  const ring = () => canvas.evaluate((element) => getComputedStyle(element).outlineStyle);
  await canvas.click({ position: { x: 300, y: 200 } });
  await expect(canvas).toBeFocused();
  expect(await ring()).toBe("none");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(canvas).toBeFocused();
  expect(await ring()).toBe("solid");
});
