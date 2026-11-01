import { expect, test } from "@playwright/test";

test("the interval registry block renders automatic domains and inspects source endpoints", async ({ page }) => {
  const home = await page.request.get("/");
  expect(home.status()).toBe(200);
  expect(await home.text()).toContain("Interval timeline");
  await page.goto("/docs/components/interval");
  const example = page.locator('[data-chart-example="interval"]');
  // The server placeholder can be replaced during hydration. The editor exists
  // only after ClientOnly has mounted, so scroll that stable client target.
  const editor = example.locator("[data-live-playground]");
  await expect(editor).toBeAttached();
  await editor.scrollIntoViewIfNeeded();
  const frame = example.frameLocator("iframe");
  const canvas = frame.getByLabel("Interval chart", { exact: true });
  await expect(canvas).toBeVisible();
  await expect(frame.locator(".kvick-axis-tick-label").first()).toBeVisible();
  await expect(frame.locator("[data-render-status]")).toHaveAttribute("data-render-status", "rendered");
  await canvas.focus();
  await page.keyboard.press("Enter");
  const tooltip = frame.getByRole("tooltip");
  await expect(tooltip).toContainText("Start");
  await expect(tooltip).toContainText("End");
  await expect(tooltip).toContainText(/08:00|8:00/);
  await expect(tooltip).toContainText("11:00");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await example.screenshot({ path: test.info().outputPath("interval-phone.png") });
});
