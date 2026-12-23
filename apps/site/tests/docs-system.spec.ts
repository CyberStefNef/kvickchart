import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("chart catalog leads to a working preview, exact source, and install command", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/docs/components");
  await page.getByRole("searchbox", { name: "Find a chart" }).fill("candlestick");
  await page.getByRole("link", { name: /Chart block Candlestick/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Candlestick" })).toBeVisible();
  const example = page.locator('[data-chart-example="candlestick"]');
  await expect(example.frameLocator("iframe").locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered");
  await example.getByRole("tab", { name: "Source" }).click();
  await example.getByRole("button", { name: "Copy playground code" }).click();
  const source = await page.evaluate(() => navigator.clipboard.readText());
  expect(source).toContain("export function KvickChartCandlestick");
  expect(source).toContain('"open": "open"');
  await example.getByRole("tab", { name: "Source" }).press("ArrowLeft");
  await expect(example.getByRole("tab", { name: "Preview", exact: true })).toBeFocused();
  await expect(example.frameLocator("iframe").locator("canvas")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download registry item", exact: true })).toHaveAttribute("href", "/r/kvick-chart-candlestick.json");
  await expect(page).toHaveTitle("Candlestick · KvickChart docs");
  await page.screenshot({ path: "test-results/docs-chart-desktop.png", fullPage: true });
});

test("mobile navigation separates learning paths and closes after navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs/start/overview");
  await page.getByRole("button", { name: "Open documentation menu" }).click();
  const menu = page.getByRole("dialog");
  await expect(menu).toBeVisible();
  await menu.getByRole("link", { name: "Your first chart", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Your first chart" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Previous and next pages" })).toBeVisible();
  const width = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(width.document).toBeLessThanOrEqual(width.viewport);
  await expect(page.locator('[data-chart-example="line"]').frameLocator("iframe").locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered");
  await page.screenshot({ path: "test-results/docs-quickstart-mobile.png", fullPage: true });
});

test("copy page and Markdown expose working source without JavaScript", async ({ page, context, request }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/docs/components/line");
  await page.getByRole("button", { name: "Copy page", exact: true }).click();
  await expect(page.getByText("Page copied", { exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("export function KvickChartLine");
  expect(copied).toContain("npx shadcn@latest add");
  expect(copied).not.toContain("<ChartExample");
  await expect(page.locator('head link[rel="alternate"][type="text/markdown"]')).toHaveAttribute("href", "/docs/components/line.md");
  const markdown = await request.get("/docs/components/line.md");
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  expect(await markdown.text()).toBe(copied);
  const live = await request.get("/docs/charts/series-types.md");
  expect(await live.text()).toContain("useKvickChart");
  expect(await live.text()).not.toContain('<Live example=');
  expect((await request.get("/docs/does-not-exist.md")).status()).toBe(404);
});

test("agent discovery links resolve to readable Markdown and registry source", async ({ request }) => {
  test.setTimeout(90000);
  const { version } = JSON.parse(await readFile(new URL("../../../package.json", import.meta.url), "utf8"));
  const index = await (await request.get("/api/docs")).json();
  expect(index.channel).toBe("alpha");
  expect(index.version).toBe(version);
  expect(index.pages.length).toBeGreaterThan(50);
  const urls = index.pages.map((page: { markdown: string }) => page.markdown);
  expect(new Set(urls).size).toBe(urls.length);
  for (let i = 0; i < urls.length; i += 8) {
    await Promise.all(urls.slice(i, i + 8).map(async (url: string) => {
      const response = await request.get(url);
      expect(response.ok(), url).toBeTruthy();
      expect(response.headers()["content-type"]).toContain("text/markdown");
      expect(await response.text()).toContain("Package version:");
    }));
  }
  const llms = await (await request.get("/llms.txt")).text();
  expect(llms).toContain("/api/docs");
  expect(llms).toContain("/docs/components/line.md");
  const all = await (await request.get("/llms-full.txt")).text();
  expect(all).toContain("export function KvickChartRadar");
  expect(all).toContain("For AI agents");
  const search = await request.get("/api/search?query=candlestick");
  expect(search.ok()).toBeTruthy();
  expect(await search.text()).toContain("components/candlestick");
});
