import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { guideSlugs, namedExamples, readGuides } from "../build/markdown.ts";
import { collectErrors, coloredPixels } from "./charts.ts";

const guides = readGuides();

test("search finds a section and opens it", async ({ page }) => {
  await page.goto("/docs/");
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Search" });
  await expect(search).toBeFocused();
  await search.fill("candlestick");
  await expect(page.locator(".search li a").first()).toContainText("Candlestick");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/docs\/charts\/#candlestick$/);
  await expect(page.getByRole("heading", { name: "Candlestick" })).toBeInViewport();

  await page.keyboard.press("Control+k");
  await search.fill("nothing matches this");
  await expect(page.getByRole("status").filter({ hasText: "Nothing found" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
});

test("the theme choice reaches live charts and survives navigation", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/docs/charts/");
  const chart = page.locator('[data-block="line"] [data-slot="kvick-chart"]');
  await page.locator('[data-block="line"]').scrollIntoViewIfNeeded();
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  const background = () => chart.evaluate((element) => getComputedStyle(element).getPropertyValue("--kvick-ground"));
  const light = await background();
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect.poll(background).not.toBe(light);
  await page.goto("/docs/data/");
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("code can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/docs/");
  const code = page.locator(".code").first();
  await code.getByRole("button", { name: "Copy" }).click();
  await expect(code.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("npm install @kvickchart/react");
});

test("pages work without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/docs/charts/");
  await expect(page.getByRole("heading", { level: 1, name: "Charts" })).toBeVisible();
  await page.getByText("Fields and source").first().click();
  await expect(page.getByRole("link", { name: "Source of KvickChartLine", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Data", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  await context.close();
});

test("a shared link has a picture", async ({ page, request }) => {
  await page.goto("/docs/python/");
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect((await request.get(`/${image!.split("/").pop()}`)).headers()["content-type"]).toBe("image/png");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Python/);
});

test("tools can read every page as Markdown", async ({ request }) => {
  const llms = await (await request.get("/llms.txt")).text();
  const all = await (await request.get("/llms-full.txt")).text();
  for (const guide of guides) {
    const response = await request.get(`/${guide.path}index.md`);
    expect(response.ok(), guide.path).toBe(true);
    expect(await response.text()).toContain(`# ${guide.title}`);
    expect(llms).toContain(`${guide.path}index.md`);
    expect(all).toContain(`# ${guide.title}`);
  }
  expect(all).toContain("npx shadcn@latest add");
  expect(all).not.toContain("<!-- block:");
});

test("the live feed adds points until it is paused", async ({ page }) => {
  await page.goto("/docs/data/");
  const feed = page.locator('[data-example="live-feed.tsx"]');
  await feed.scrollIntoViewIfNeeded();
  const labels = feed.locator(".kvick-axis-ticks-bottom .kvick-axis-tick-label");
  await expect(labels.first()).toBeVisible();
  const before = await labels.allInnerTexts();
  await feed.getByRole("button", { name: "Start feed" }).click();
  await expect.poll(() => labels.allInnerTexts()).not.toEqual(before);
  await feed.getByRole("button", { name: "Pause feed" }).click();
  await expect(feed.getByRole("button", { name: "Start feed" })).toBeVisible();
});

test("the buttons in an example change its chart", async ({ page }) => {
  const example = (file: string) => page.locator(`[data-example="${file}"]`);
  await page.goto("/docs/customize/");
  const toolbar = example("toolbar-chart.tsx");
  await toolbar.scrollIntoViewIfNeeded();
  const labels = toolbar.locator(".kvick-axis-tick-label");
  // Labels are coarser until the first drawing has arrived.
  await expect.poll(() => coloredPixels(page, toolbar.locator("canvas"))).toBeGreaterThan(150);
  const before = await labels.allInnerTexts();
  await toolbar.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => labels.allInnerTexts()).not.toEqual(before);
  await toolbar.getByRole("button", { name: "Reset" }).click();
  await expect.poll(() => labels.allInnerTexts()).toEqual(before);
});

for (const guide of guides) {
  test(`${guide.file} fits a phone and draws its examples`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/${guide.path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const { file } of namedExamples(guide).filter((example) => example.live)) {
      const example = page.locator(`[data-example="${file}"]`);
      await example.scrollIntoViewIfNeeded();
      const canvas = example.locator("canvas").first();
      await expect(canvas, file).toBeVisible();
      await expect.poll(() => coloredPixels(page, canvas), { message: file, timeout: 30_000 }).toBeGreaterThan(150);
      await expect(example.getByRole("alert")).toHaveCount(0);
      await example.screenshot({ path: test.info().outputPath(`${file}.png`) });
    }
    expect(errors).toEqual([]);
  });
}

test("every guide file is part of the site", () => {
  const files = readdirSync(resolve(import.meta.dirname, "../../../docs/guide"));
  expect(files.sort()).toEqual(guideSlugs.map((slug) => `${slug}.md`).sort());
});
