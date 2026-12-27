import { expect, test } from "@playwright/test";

test("an example shows the lines that matter and keeps the whole file at hand", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/docs/customize/");
  const example = page.locator(".example", { has: page.locator('[data-example="axis-labels.tsx"]') });
  const [part, whole] = [example.locator(".code").first(), example.locator("details .code")];
  await expect(part).toContainText('label: "Temperature (°C)"');
  await expect(part).not.toContainText("import");
  await expect(whole).toBeHidden();

  await example.getByText("Whole file").click();
  await expect(whole).toBeVisible();
  await whole.getByRole("button", { name: "Copy" }).click();
  await expect(whole.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^import \{ .*KvickChart.* \} from "@kvickchart\/react";\n/);
  expect(copied).toContain("export default function AxisLabels");
});

test("the shown lines fit next to their chart", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ["customize", "data", "build-your-own"]) {
    await page.goto(`/docs/${path}/`);
    const cut = await page.locator(".example > div:first-child > .code pre").evaluateAll((all) =>
      all.filter((code) => code.scrollWidth > code.clientWidth + 1).map((code) => code.textContent?.slice(0, 80)));
    expect(cut, path).toEqual([]);
  }
});

test("a guide is complete without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/docs/customize/");
  await page.getByText("Whole file").first().click();
  await expect(page.locator("details .code").first()).toBeVisible();
  await expect(page.locator(".live noscript p").first()).toBeVisible();
  await context.close();
});

test("the sidebar lists the sections of the open guide", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/docs/customize/");
  const sidebar = page.getByRole("navigation", { name: "Documentation" });
  const sections = await page.locator("main h2").evaluateAll((all) => all.map((heading) => `#${heading.id}`));
  expect(await sidebar.locator("[data-toc-link]").evaluateAll((all) => all.map((link) => link.getAttribute("href")))).toEqual(sections);
});

test("linked charts zoom and reset together, whichever one is used", async ({ page }) => {
  await page.goto("/docs/customize/");
  const example = page.locator('[data-example="linked-charts.tsx"]');
  await example.scrollIntoViewIfNeeded();
  await expect(example.locator('[data-render-status="rendered"]')).toHaveCount(2, { timeout: 30_000 });
  const labels = (index: number) => example.locator('[data-slot="kvick-chart"]').nth(index)
    .locator(".kvick-axis-tick-label", { hasText: "Jan" }).allInnerTexts();
  const start = await labels(0);
  expect(await labels(1)).toEqual(start);

  for (const [used, other] of [[0, 1], [1, 0]] as const) {
    await example.locator("canvas").nth(used).focus();
    await page.keyboard.press("Enter");
    // Presses that come faster than the chart answers count as one, which can leave the labels as they are.
    await expect.poll(async () => {
      await page.keyboard.press("+");
      return labels(other);
    }).not.toEqual(start);
    await expect.poll(async () => (await labels(used)).join()).toBe((await labels(other)).join());
    await page.keyboard.press("0");
    await expect.poll(() => labels(other)).toEqual(start);
  }
});

test("one tooltip and one line read all plots on a shared time axis", async ({ page }) => {
  await page.goto("/docs/customize/");
  const chart = page.locator('[data-example="two-plots.tsx"]');
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator('[data-render-status="rendered"]')).toBeVisible({ timeout: 30_000 });
  await chart.locator("canvas").hover({ position: { x: 320, y: 90 } });
  await expect(chart.locator(".kvick-tooltip")).toContainText(/temperature.*rain/s);
  const lines = chart.locator(".kvick-keyboard-cursor-x");
  await expect(lines).toHaveCount(2);
  await expect.poll(async () => {
    const [above, below] = await lines.evaluateAll((all) => all.map((line) => line.getBoundingClientRect().x));
    return Math.abs(above! - below!);
  }).toBeLessThan(1);
});

test("the keyboard finds the button for the data table, and nothing covers it", async ({ page }) => {
  await page.goto("/docs/customize/");
  const chart = page.locator('[data-slot="kvick-chart"]').first();
  await chart.scrollIntoViewIfNeeded();
  await expect(chart).toHaveAttribute("data-render-status", "rendered", { timeout: 30_000 });
  await chart.locator("canvas").focus();
  const button = chart.getByRole("button", { name: "View data" });
  await expect(async () => {
    await page.keyboard.press("Tab");
    // Read once: to wait here would lead to another key, away from the button.
    expect(await button.evaluate((node) => node === document.activeElement)).toBe(true);
  }).toPass();
  expect(await button.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === node;
  })).toBe(true);
  await page.keyboard.press("Enter");
  await expect(chart.getByRole("table")).toBeVisible();
});
