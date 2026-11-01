import { expect, test } from "@playwright/test";

const sample = `import { useMemo } from "react";
import { defineChart, useKvickChart } from "@kvickchart/react";
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart";
const data = [{ x: 0, y: 10 }, { x: 1, y: 35 }, { x: 2, y: 20 }];
export default function Example({ theme = "light" }) {
  const definition = useMemo(() => defineChart()({
    axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [{ id: "signal", label: "Edited signal", type: "line", x: "x", y: "y", xAxis: "x", yAxis: "y", pane: "main" }],
    theme: kvickChartThemes[theme],
  }), [theme]);
  const chart = useKvickChart({ data, definition });
  return <KvickChartFrame chart={chart} aria-label="Edited chart" />;
}`;

test("editing real TSX updates the chart, reports errors, and recovers", async ({ page, context }) => {
  test.setTimeout(90000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/docs/components/basic");
  const playground = page.locator("[data-live-playground]");
  await playground.scrollIntoViewIfNeeded();
  const preview = playground.frameLocator('iframe[title="Live chart preview"]');
  await expect(preview.locator('[data-render-status="rendered"]')).toBeVisible({ timeout: 30000 });
  const editor = playground.locator(".cm-content");
  await editor.fill(sample);
  await expect(preview.getByRole("button", { name: "Edited signal", exact: true })).toBeVisible();
  await expect(preview.locator('[data-render-status="rendered"]')).toBeVisible();
  await editor.fill(sample + "\nconst = broken;");
  await expect(playground.getByRole("alert")).toContainText("Couldn’t run this edit");
  await expect(preview.getByRole("button", { name: "Edited signal", exact: true })).toBeVisible();
  await editor.fill(sample.replace("Edited signal", "Recovered signal"));
  await expect(preview.getByRole("button", { name: "Recovered signal", exact: true })).toBeVisible();
  await expect(playground.getByRole("alert")).toHaveCount(0);
  await editor.fill(sample.replace("return <KvickChartFrame", 'throw new Error("Intentional runtime error"); return <KvickChartFrame'));
  await expect(playground.getByRole("alert")).toContainText("Intentional runtime error");
  await editor.fill(sample);
  await expect(preview.getByRole("button", { name: "Edited signal", exact: true })).toBeVisible();
  await playground.getByRole("checkbox", { name: "Live updates" }).uncheck();
  await editor.fill(sample.replace("Edited signal", "Manual update"));
  await expect(preview.getByRole("button", { name: "Edited signal", exact: true })).toBeVisible();
  await playground.getByRole("button", { name: /^Run/ }).click();
  await expect(preview.getByRole("button", { name: "Manual update", exact: true })).toBeVisible();
  await playground.getByRole("button", { name: "Copy playground code" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Manual update");
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await expect(preview.locator("html")).toHaveClass(/dark/);
  await expect.poll(() => preview.locator("canvas").evaluate(canvas => {
    const copy = document.createElement("canvas"); copy.width = canvas.width; copy.height = canvas.height;
    const ctx = copy.getContext("2d")!; ctx.drawImage(canvas, 0, 0);
    return ctx.getImageData(2, 2, 1, 1).data[0];
  })).toBeLessThan(60);
  await playground.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(preview.getByRole("button", { name: "Value", exact: true })).toBeVisible();
  await expect(playground).toHaveAttribute("data-phase", "Live");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/docs-dark-workbench.png", fullPage: true });
});

test("a chart page exposes editable installed source on mobile", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs/components/bar");
  const playground = page.locator("[data-live-playground]");
  await playground.scrollIntoViewIfNeeded();
  const preview = playground.frameLocator("iframe");
  await expect(preview.locator('[data-render-status="rendered"]')).toBeVisible({ timeout: 30000 });
  await playground.getByRole("button", { name: "Copy playground code" }).click();
  const source = await page.evaluate(() => navigator.clipboard.readText());
  expect(source).toContain("KvickChartBar");
  await playground.locator(".cm-content").fill(source.replace('"Actual"', '"My measurements"'));
  await expect(preview.getByRole("button", { name: "My measurements", exact: true })).toBeVisible();
  await expect(playground).toHaveAttribute("data-phase", "Live");
  await page.evaluate(() => window.scrollTo(0, 0));
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1]);
  await page.screenshot({ path: "test-results/docs-editor-mobile.png", fullPage: true });
});


test("guided API examples open as runnable, editable TSX", async ({ page }) => {
  test.setTimeout(90000);
  for (const path of ["charts/series-types", "charts/native-types", "react/runtime-editing"]) {
    await page.goto(`/docs/${path}`);
    const guided = page.locator("[data-live-example]").first();
    await guided.getByRole("button", { name: "Edit code", exact: true }).click();
    const playground = guided.locator("[data-live-playground]");
    const preview = playground.frameLocator("iframe");
    await expect(preview.locator('[data-render-status="rendered"]')).toBeVisible({ timeout: 30000 });
    await expect(playground).toHaveAttribute("data-phase", "Live");
    await expect(playground.getByRole("alert")).toHaveCount(0);
    if (path === "react/runtime-editing") {
      await page.getByRole("button", { name: "Use dark theme" }).click();
      await expect.poll(() => preview.locator("canvas").evaluate(canvas => {
        const copy = document.createElement("canvas"); copy.width = canvas.width; copy.height = canvas.height;
        const ctx = copy.getContext("2d")!; ctx.drawImage(canvas, 0, 0);
        return ctx.getImageData(2, 2, 1, 1).data[0];
      })).toBeLessThan(60);
    }
    await guided.getByRole("button", { name: "Back to guided example" }).click();
    await expect(guided.locator("[data-live-playground]")).toHaveCount(0);
  }
});
