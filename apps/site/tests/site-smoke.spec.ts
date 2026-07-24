import { expect, test } from "@playwright/test";

test("presents the product and starts the real chart renderer", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: /Analysis charts that stay responsive/,
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Read the quick start" })).toHaveAttribute(
    "href",
    "/docs/getting-started",
  );
  const chart = page.locator('[data-slot="kvick-chart"]').first();
  await expect(
    chart.locator('canvas[aria-label="Temperature, pressure, and system load over time"]'),
  ).toBeVisible();
  await expect(chart).toHaveAttribute("data-surface-status", "ready");
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  await expect(chart.locator('[data-slot="kvick-chart-status"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("serves the feature catalog and focused examples", async ({ page }) => {
  await page.goto("/features");
  await expect(page.getByRole("heading", { level: 1, name: /Everything KvickChart/ })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(18);
  await expect(page.getByRole("link", { name: "Open the capability matrix" })).toBeVisible();

  await page.goto("/examples");
  await expect(page.getByRole("heading", { level: 1, name: /complete feature set/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run the example" })).toBeVisible();
  await expect(page.locator("#mark-gallery").getByRole("toolbar")).toBeVisible();
  await expect(
    page.locator('#transform-pipeline [data-slot="kvick-chart"]'),
  ).toHaveAttribute("data-render-status", "rendered");

  const workspace = page.locator("#analysis-workspace");
  await expect(workspace.getByText(/02:00 CEST/)).toBeVisible();
  await expect(workspace.getByText(/02:00 CET/)).toBeVisible();
  await workspace.getByRole("button", { name: "View data" }).click();
  await expect(workspace.getByRole("dialog", { name: "Chart data" })).toBeVisible();
  await workspace.getByRole("button", { name: "Close" }).click();
});

test("live examples receive hover and wheel interaction through the canvas", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/examples");

  const section = page.locator("#mark-gallery");
  const chart = section.locator('[data-slot="kvick-chart"]');
  const canvas = section.locator('[data-slot="kvick-chart-surface"]');
  await chart.scrollIntoViewIfNeeded();
  await expect(chart).toHaveAttribute("data-render-status", "rendered");

  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  const hitTarget = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-slot"),
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(hitTarget).toBe("kvick-chart-surface");

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(section.locator('[data-slot="kvick-chart-tooltip"]')).toBeVisible();

  const ticks = section.locator('[data-axis-id="x"] .kvick-axis-tick-label');
  const before = await ticks.allTextContents();
  await page.mouse.wheel(0, -420);
  await expect
    .poll(async () => JSON.stringify(await ticks.allTextContents()))
    .not.toBe(JSON.stringify(before));
  expect(pageErrors).toEqual([]);
});

test("runtime example applies resident data, style, visibility, and definition commands", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/examples");

  const section = page.locator("#runtime-editing");
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator('[data-slot="kvick-chart"]')).toHaveAttribute(
    "data-render-status",
    "rendered",
  );

  for (const [button, result] of [
    ["Append 36", "Append 36: applied"],
    ["Replace values", "Replace value: applied"],
    ["Hide line", "Visibility: applied"],
    ["Change color", "Style: applied"],
    ["Add scatter", "Add scatter: applied"],
  ] as const) {
    await section.getByRole("button", { name: button, exact: true }).click();
    await expect(section.locator("output")).toHaveText(result);
  }
  await expect(section.getByRole("button", { name: "Remove scatter", exact: true })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("renders navigable documentation and machine-readable text", async ({ page, request }) => {
  await page.goto("/docs/getting-started");
  await expect(page.getByRole("heading", { level: 1, name: "Getting started" })).toBeVisible();
  await expect(page.locator("#define-the-chart").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Work with data" })).toBeVisible();
  await expect(page.locator("[data-doc-example-for]")).toHaveCount(5);
  const exampleToggle = page.getByRole("button", {
    name: /Example: Define the chart/,
  });
  await expect(exampleToggle).toHaveAttribute("aria-expanded", "false");
  await page.waitForLoadState("networkidle");
  await exampleToggle.click();
  await expect(exampleToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('[data-slot="kvick-chart"]')).toHaveAttribute(
    "data-render-status",
    "rendered",
  );

  await page.goto("/docs/reference/transforms");
  await expect(page.locator("[data-doc-example-for]")).toHaveCount(7);
  const filterExample = page.getByRole("button", { name: /Example: Filter/ });
  await expect(filterExample).toHaveAttribute("aria-expanded", "false");
  await page.waitForLoadState("networkidle");
  await filterExample.click();
  await expect(filterExample).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.locator('[data-doc-example-for="filter"] [data-slot="kvick-chart"]'),
  ).toHaveAttribute("data-render-status", "rendered");
  await expect(
    page.locator('[data-doc-example-for="filter"] [data-slot="kvick-chart-legend"] button'),
  ).toHaveCount(1);

  const llms = await request.get("/llms.txt");
  expect(llms.ok()).toBe(true);
  await expect(llms.text()).resolves.toContain("KvickChart documentation");
  await expect(llms.text()).resolves.toContain("Capability matrix");
});
