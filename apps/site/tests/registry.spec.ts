import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const { version } = JSON.parse(readFileSync(new URL("../../../packages/react/package.json", import.meta.url), "utf8"));

test("downloadable blocks include their source dependencies", async ({ request }) => {
  for (const name of ["basic", "signals", "remote"]) {
    const response = await request.get(`/r/kvick-chart-${name}.json`);
    expect(response.ok()).toBeTruthy();
    const item = await response.json();
    expect(item.registryDependencies).toEqual([]);
    expect(item.dependencies).toContain(`@kvickchart/react@${version}`);
    expect(item.files.some((file: { target: string; content: string }) =>
      file.target === "components/ui/kvick-chart.tsx" && file.content.includes("function KvickChartFrame"))).toBeTruthy();
    expect(item.files.some((file: { target: string }) => file.target === `components/kvick-chart-${name}.tsx`)).toBeTruthy();
  }
});

test("starter connects help shortcuts, data, and readable mobile layout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs/start/your-first-chart");
  const starter = page.locator('[data-chart-example="line"]').frameLocator('iframe');
  const canvas = starter.locator("canvas");
  await expect(starter.locator(".kvick-axis-tick-label").first()).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  await canvas.focus();
  await page.keyboard.press("?");
  await expect(starter.getByRole("dialog", { name: "Chart keyboard help" })).toBeVisible();
  await starter.getByRole("button", { name: "Close help" }).click();
  await expect(starter.getByRole("toolbar")).toHaveCount(0);
  await page.keyboard.press("Shift+Enter");
  await expect(starter.getByRole("table")).toBeVisible();
  await starter.getByRole("button", { name: "Close", exact: true }).click();
  await expect(canvas).toBeFocused();
  const sizes = await starter.locator("#runtime-preview").evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.width + 1);
  await starter.locator("#runtime-preview").screenshot({ path: "test-results/registry-starter-mobile.png" });
});

test("623 signals have bounded controls, reversible isolation, and paged readings", async ({ page, context }) => {
  test.setTimeout(90000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/docs/components/signals");
  await page.getByRole("button", { name: "Copy playground code" }).click();
  const source = await page.evaluate(() => navigator.clipboard.readText());
  await page.locator(".cm-content").fill(source.replace("seriesCount = 64", "seriesCount = 623"));
  await page.locator('[data-chart-example="signals"] iframe').scrollIntoViewIfNeeded();
  await expect(page.locator("[data-live-playground]")).toHaveAttribute("data-phase", "Live");
  const example = page.locator('[data-chart-example="signals"]').frameLocator('iframe');
  await expect(example.locator(".kvick-axis-tick-label").first()).toBeVisible();
  await example.getByRole("button", { name: "Series", exact: true }).click();
  await expect(example.getByRole("checkbox")).toHaveCount(20);
  await example.getByRole("searchbox").fill("signal-400");
  await expect(example.getByRole("checkbox")).toHaveCount(1);
  await example.getByRole("button", { name: "Isolate signal-400" }).click();
  await expect(example.getByRole("button", { name: "Restore visibility" })).toBeEnabled();
  await example.getByRole("button", { name: "Close series" }).click();
  await example.getByRole("button", { name: "Series", exact: true }).click();
  await example.getByRole("button", { name: "Restore visibility" }).click();
  await expect(example.getByRole("button", { name: "Restore visibility" })).toBeDisabled();
  await example.getByRole("searchbox").fill("");
  await expect(example.getByRole("checkbox").first()).toBeChecked();
  await example.getByRole("button", { name: "Close series" }).click();
  const canvas = example.locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  await canvas.focus();
  const plot = await example.locator('[data-slot="kvick-chart-frame-plot"]').boundingBox();
  expect(plot).not.toBeNull();
  // A chart that is still settling after the edit drops its reading and pin, so
  // hover and pin again until the pin stays. Send the shortcut to the current
  // canvas, because the edit can also replace the iframe.
  const pinned = example.getByRole("group", { name: "Pinned chart reading" });
  let nudge = 0;
  await expect(async () => {
    if (!await pinned.isVisible()) {
      nudge = 1 - nudge;
      await page.mouse.move(plot!.x + plot!.width / 2 + nudge, plot!.y + plot!.height / 2);
      await expect(example.locator('[data-slot="kvick-chart-reading-pages"]')).toContainText("of 623", { timeout: 10_000 });
      await canvas.press("p");
    }
    // Long enough for a slow machine: pressing P again would unpin the reading.
    await expect(pinned).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(250);
    expect(await pinned.isVisible()).toBe(true);
  }).toPass({ timeout: 40_000 });
  await expect(example.getByRole("button", { name: "Next readings" })).toBeVisible();
  await expect(example.getByRole("button", { name: /^Highlight signal-/ })).toHaveCount(12);
  await example.getByRole("button", { name: "Next readings" }).click();
  await expect(example.locator('[data-slot="kvick-chart-reading-pages"]')).toContainText("13–24 of 623");
  await example.locator("#runtime-preview").screenshot({ path: "test-results/registry-signals.png" });
});

test("remote source can retry and exposes native inspection without a table reader", async ({ page }) => {
  test.setTimeout(60000);
  let requests = 0;
  await page.route("**/examples/signal.columns", async route => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: "Temporarily unavailable" });
    else await route.continue();
  });
  await page.goto("/docs/components/remote");
  const example = page.locator('[data-chart-example="remote"]').frameLocator('iframe');
  await example.getByRole("button", { name: "Retry loading" }).click();
  await expect(example.locator(".kvick-axis-tick-label").first()).toBeVisible();
  await example.locator("canvas").focus();
  await page.keyboard.press("Shift+Enter");
  await expect(example.getByText(/720 observations loaded/)).toBeVisible();
  expect(requests).toBe(2);
  await example.getByRole("button", { name: "Close", exact: true }).click();
  await expect(example.locator("canvas")).toBeFocused();
});

test("every chart family installs from its preview and fits a mobile frame", async ({ page, request }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const manifest = await (await request.get("/r/registry.json")).json();
  const kinds = manifest.items.filter((item: { name: string; type: string }) => item.type === "registry:block" && !["kvick-chart-basic", "kvick-chart-signals", "kvick-chart-remote"].includes(item.name)).map((item: { name: string }) => item.name.replace("kvick-chart-", ""));
  expect(kinds).toHaveLength(18);
  expect(kinds).toContain("interval");
  for (const kind of kinds) {
    await page.goto(`/docs/components/${kind}`);
    const gallery = page.locator(`[data-chart-example="${kind}"]`).frameLocator("iframe");
    const canvas = gallery.locator("canvas");
    await canvas.scrollIntoViewIfNeeded();
    await expect(gallery.locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered");
    await canvas.focus();
    await page.keyboard.press("Enter");
    await expect(gallery.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    const sizes = await gallery.locator("#runtime-preview").evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
    expect(sizes.scroll, kind).toBeLessThanOrEqual(sizes.width + 1);
    const clippedLabels = await gallery.locator('[data-slot="kvick-chart"]').evaluate(element => {
      const frame = element.getBoundingClientRect();
      return [...element.querySelectorAll(".kvick-axis-tick-label")].filter(label => {
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect();
        return text.left < frame.left || text.right > frame.right;
      }).map(label => label.textContent);
    });
    expect(clippedLabels, kind).toEqual([]);
    const download = page.getByRole("link", { name: "Download registry item", exact: true });
    await expect(download).toHaveAttribute("href", `/r/kvick-chart-${kind}.json`);
    const response = await request.get((await download.getAttribute("href"))!);
    expect(response.ok(), kind).toBeTruthy();
    const item = await response.json();
    expect(item.files).toHaveLength(2);
    expect(item.registryDependencies).toEqual([]);
    expect(item.files.every((file: { content: string }) => !file.content.includes("../../../../"))).toBeTruthy();
    if (["heatmap", "radar", "donut"].includes(kind)) {
      await gallery.locator('[data-slot="kvick-chart"]').screenshot({ path: `test-results/registry-${kind}-mobile.png` });
    }
  }
  expect(errors).toEqual([]);
});
