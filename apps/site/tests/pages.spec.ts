import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { guideSlugs, namedExamples, readBlocks, readChartPages, readGuides, siteUrl } from "../build/markdown.ts";
import { collectErrors, coloredPixels } from "./charts.ts";

const guides = readGuides();
const charts = readChartPages(readBlocks());

test("search finds a section and opens it", async ({ page }) => {
  await page.goto("/docs/");
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Search" });
  await expect(search).toBeFocused();
  await search.fill("candlestick");
  await expect(page.locator(".search li a").first()).toContainText("Candlestick");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/docs\/charts\/candlestick\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Candlestick chart" })).toBeInViewport();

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
  for (const guide of [...guides, ...charts]) {
    const response = await request.get(`/${guide.path}index.md`);
    expect(response.ok(), guide.path).toBe(true);
    expect(await response.text()).toContain(`# ${guide.title}`);
    expect(llms).toContain(`${guide.path}index.md`);
  }
  for (const guide of guides) expect(all).toContain(`# ${guide.title}`);
  expect(all).toContain("npx shadcn@latest add");
  expect(all).not.toContain("<!-- block:");
});

test("search engines find every page, each with its own title and description", async ({ request }) => {
  expect(await (await request.get("/robots.txt")).text()).toContain(`Sitemap: ${siteUrl}/sitemap.xml`);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const addresses = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!);
  for (const { path } of [...guides, ...charts]) expect(addresses).toContain(`${siteUrl}/${path}`);

  const seen = new Map<string, string>();
  for (const address of addresses) {
    const response = await request.get(address.slice(siteUrl.length));
    expect(response.ok(), address).toBe(true);
    const html = await response.text();
    expect(html, address).toContain(`<link rel="canonical" href="${address}">`);
    expect(html, address).not.toContain("noindex");
    for (const pattern of [/<title>([^<]+)/, /<meta name="description" content="([^"]+)"/]) {
      const text = pattern.exec(html)![1]!;
      expect(seen.get(text), `${address} repeats "${text}"`).toBeUndefined();
      seen.set(text, address);
    }
    for (const [, data] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) JSON.parse(data!);
  }
  expect(await (await request.get("/404.html")).text()).toContain('content="noindex"');
});

test("a chart has its own page, with its source", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/docs/charts/heatmap/");
  await expect(page.locator('.live [data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered", { timeout: 30_000 });
  await expect(page.locator(".code").last()).toContainText("export function KvickChartHeatmap");
  await expect(page.getByRole("navigation", { name: "Documentation" }).locator('[aria-current="page"]')).toHaveText("Heatmap");
  await page.getByRole("link", { name: "All charts" }).click();
  await page.getByRole("link", { name: "More about OHLC charts" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "OHLC chart" })).toBeVisible();
  expect(errors).toEqual([]);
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
  const files = readdirSync(resolve(import.meta.dirname, "../../../docs/guide"), { recursive: true });
  expect(files.sort()).toEqual(["charts", ...guideSlugs.map((slug) => `${slug}.md`), ...charts.map((page) => page.file)].sort());
});
