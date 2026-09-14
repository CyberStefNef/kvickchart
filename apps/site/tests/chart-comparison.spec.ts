import { expect, test } from "@playwright/test";
import { colorToHex } from "@kvickchart/core";
import { exampleTheme } from "../src/examples/chart-theme";

const kinds = ["line", "area", "bar", "scatter", "grouped", "stacked", "percent", "horizontal", "radar", "radial", "pie", "donut", "heatmap", "candlestick", "ohlc", "boxplot", "errorbar"];

test("all chart types have a working side-by-side shadcn reference", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/compare");
  await expect(page.getByRole("heading", { name: "Chart style comparison", exact: true })).toBeVisible();
  for (const kind of kinds) {
    const pair = page.locator(`[data-comparison="${kind}"]`);
    await pair.scrollIntoViewIfNeeded();
    const native = pair.locator('[data-slot="kvick-chart"]');
    await expect(native).toHaveAttribute("data-render-status", "rendered");
    const reference = pair.locator(`[data-reference-chart="${kind}"]`);
    await expect(reference.locator(".recharts-surface")).toBeVisible();
    await expect(reference.locator(".recharts-surface path, .recharts-surface rect").first()).toBeAttached();
    if (kind === "grouped") {
      await reference.locator(".recharts-bar-rectangle").first().hover();
      await expect(reference.locator(".recharts-tooltip-wrapper")).toBeVisible();
      await expect(reference.locator(".recharts-tooltip-wrapper")).toContainText("Actual");
    }
    await page.mouse.move(0, 0);
    await pair.screenshot({ path: test.info().outputPath(`${kind}.png`) });
  }
  expect(errors).toEqual([]);
});

test("comparisons stack on mobile, follow dark mode, and label custom references", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/compare");
  await expect(page.locator("html")).toHaveClass(/dark/);
  const pair = page.locator('[data-comparison="donut"]');
  await pair.scrollIntoViewIfNeeded();
  const native = pair.locator('[data-slot="kvick-chart"]');
  await expect(native).toHaveAttribute("data-render-status", "rendered");
  const reference = pair.locator('[data-reference-chart="donut"]');
  await expect(reference.locator(".recharts-surface")).toBeVisible();
  const a = (await native.boundingBox())!, b = (await reference.boundingBox())!;
  expect(b.y).toBeGreaterThan(a.y + a.height);
  expect(Math.abs(a.width - b.width)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('[data-comparison="candlestick"]')).toContainText("no stock shadcn example");
});

test("native translucent fills match CSS compositing on light and dark backgrounds", async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => localStorage.removeItem("kvickchart-theme"));
  const cases = [
    { kind: "area", rgb: [37, 99, 235], alpha: 0.25 },
    { kind: "scatter", rgb: [96, 165, 250], alpha: 0.9 },
    { kind: "boxplot", rgb: [37, 99, 235], alpha: 0.35 },
  ];
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode });
    await page.goto("/compare");
    if (mode === "dark") await expect(page.locator("html")).toHaveClass(/dark/);
    else await expect(page.locator("html")).not.toHaveClass(/dark/);
    for (const { kind, rgb, alpha } of cases) {
      const pair = page.locator(`[data-comparison="${kind}"]`);
      await pair.scrollIntoViewIfNeeded();
      const native = pair.locator('[data-slot="kvick-chart"]');
      await expect(native).toHaveAttribute("data-render-status", "rendered");
      const reference = pair.locator(`[data-reference-chart="${kind}"]`);
      await expect(reference.locator(".recharts-surface")).toBeVisible();
      for (const [renderer, chart] of [["native", native], ["reference", reference]] as const) {
        const background = await chart.evaluate((element, nativeBackground) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 1;
          const context = canvas.getContext("2d")!;
          context.fillStyle = nativeBackground ?? getComputedStyle(element).backgroundColor;
          context.fillRect(0, 0, 1, 1);
          const pixel = context.getImageData(0, 0, 1, 1).data;
          if (pixel[3] !== 255) throw new Error("Comparison background must be opaque");
          return [...pixel.slice(0, 3)];
        }, renderer === "native" ? colorToHex(exampleTheme(mode).background!) : null);
        const expected = rgb.map((channel, i) => Math.round(channel * alpha + background[i] * (1 - alpha)));
        // The worker's rendered acknowledgement can precede browser composition.
        await expect(async () => {
          const png = (await chart.screenshot({ path: test.info().outputPath(`${mode}-${kind}-${renderer}.png`) })).toString("base64");
          const matchingPixels = await page.evaluate(async ({ png, expected }) => {
            const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width; canvas.height = bitmap.height;
            const context = canvas.getContext("2d")!;
            context.drawImage(bitmap, 0, 0);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
            bitmap.close();
            let matches = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              if (expected.every((channel, c) => Math.abs(pixels[i + c] - channel) <= 1)) matches++;
            }
            return matches;
          }, { png, expected });
          expect(matchingPixels, `${mode} ${kind} ${renderer}: expected CSS fill ${expected}`).toBeGreaterThan(100);
        }).toPass({ timeout: 10_000, intervals: [100, 250, 500] });
      }
    }
  }
});


test("radius and gradient controls update both renderers", async ({ page }) => {
  await page.goto("/compare");
  const bar = page.locator('[data-comparison="bar"]');
  await bar.scrollIntoViewIfNeeded();
  const nativeBar = bar.locator('[data-slot="kvick-chart"]');
  await expect(nativeBar).toHaveAttribute("data-render-status", "rendered");
  const slider = bar.getByRole("slider", { name: "Bar radius" });
  await slider.fill("0");
  await expect(bar.locator("output")).toHaveText("0px");
  await page.waitForTimeout(250);
  const square = await nativeBar.screenshot();
  await slider.fill("12");
  await expect(bar.locator("output")).toHaveText("12px");
  await expect(async () => expect(await nativeBar.screenshot()).not.toEqual(square)).toPass();
  await bar.screenshot({ path: test.info().outputPath("rounded-bars.png") });
  const area = page.locator('[data-comparison="area"]');
  await area.scrollIntoViewIfNeeded();
  const nativeArea = area.locator('[data-slot="kvick-chart"]');
  await expect(nativeArea).toHaveAttribute("data-render-status", "rendered");
  await page.waitForTimeout(250);
  const solid = await nativeArea.screenshot();
  await area.getByRole("checkbox", { name: "Gradient fill" }).check();
  await expect(async () => expect(await nativeArea.screenshot()).not.toEqual(solid)).toPass();
  await expect(area.locator('.recharts-area-area')).toHaveAttribute("fill", "url(#comparison-area-fade)");
  await area.screenshot({ path: test.info().outputPath("gradient-area.png") });
});

test("mobile heatmap labels, legend, and footer have separate space", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/compare");
  const pair = page.locator('[data-comparison="heatmap"]');
  await pair.scrollIntoViewIfNeeded();
  const chart = pair.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  const tick = await chart.locator('.kvick-axis-ticks-bottom').boundingBox();
  const legend = await chart.locator('[aria-label="Intensity: 0 to 100"]').boundingBox();
  const footer = await chart.getByText("Monday–Tuesday · Two sessions daily", { exact: true }).boundingBox();
  expect(tick!.y + tick!.height).toBeLessThan(legend!.y);
  expect(legend!.y + legend!.height).toBeLessThan(footer!.y);
  await pair.screenshot({ path: test.info().outputPath("mobile-heatmap.png") });
});

test("grouped bars keep the same configurable inner gap as the reference", async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/compare");
  for (const kind of ["grouped", "horizontal"]) {
    const pair = page.locator(`[data-comparison="${kind}"]`);
    await pair.scrollIntoViewIfNeeded();
    const native = pair.locator('[data-slot="kvick-chart"]');
    await expect(native).toHaveAttribute("data-render-status", "rendered");
    const reference = pair.locator(`[data-reference-chart="${kind}"]`);
    for (const gap of [4, 12, 0]) {
      await pair.getByRole("slider", { name: "Bar gap" }).fill(String(gap));
      for (const chart of [native, reference]) {
        await expect(async () => {
          const png = (await chart.screenshot()).toString("base64");
          const gaps = await page.evaluate(async ({ png, horizontal }) => {
            const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width; canvas.height = bitmap.height;
            const context = canvas.getContext("2d")!;
            context.drawImage(bitmap, 0, 0); bitmap.close();
            const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
            let best: Array<{ start: number; end: number; color: number }> = [];
            let bestSize = 0;
            const along = horizontal ? canvas.height : canvas.width;
            const across = horizontal ? canvas.width : canvas.height;
            for (let row = 0; row < across; row++) {
              const runs: typeof best = [];
              for (let column = 0; column < along; column++) {
                const index = (horizontal ? column * canvas.width + row : row * canvas.width + column) * 4;
                const color = [[37, 99, 235], [96, 165, 250]].findIndex(rgb => rgb.every((v, c) => Math.abs(data[index + c] - v) <= 2));
                if (color < 0) continue;
                const last = runs.at(-1);
                if (last && last.end === column && last.color === color) last.end++;
                else runs.push({ start: column, end: column + 1, color });
              }
              const size = runs.reduce((sum, run) => sum + run.end - run.start, 0);
              if (runs.length === 8 && size > bestSize) { best = runs; bestSize = size; }
            }
            return [0, 2, 4, 6].map(index => best[index + 1]?.start - best[index]?.end);
          }, { png, horizontal: kind === "horizontal" });
          for (const measured of gaps) expect(Math.abs(measured - gap)).toBeLessThanOrEqual(1);
        }).toPass({ timeout: 10_000 });
      }
    }
    await pair.getByRole("slider", { name: "Bar gap" }).fill("4");
    await pair.screenshot({ path: test.info().outputPath(`${kind}-spacing.png`) });
  }
});

for (const kind of ["radar", "radial"]) {
  test(`${kind} hover follows marks, leaves tracks empty, and fits mobile`, async ({ page }) => {
    await page.goto("/compare");
    const pair = page.locator(`[data-comparison="${kind}"]`);
    await pair.scrollIntoViewIfNeeded();
    const native = pair.locator('[data-slot="kvick-chart"]');
    await expect(native).toHaveAttribute("data-render-status", "rendered");
    const plot = await native.locator("[data-example-plot]").boundingBox();
    expect(plot).not.toBeNull();
    const { x, y, width, height } = plot!;
    const radius = Math.min(width, height) / 2 - 2;
    const cx = x + width / 2;
    const cy = y + height / 2;
    const angle = -Math.PI / 2 + (kind === "radial" ? Math.PI * 0.3 : 0);
    const r = radius * (kind === "radar" ? 0.8 * 0.3 : 0.3 + 0.7 / 8);
    await page.mouse.move(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
    const tooltip = native.locator('[data-slot="kvick-chart-tooltip"]');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText("12");
    await page.mouse.move(cx, cy + radius * (kind === "radar" ? 0.9 : 0.3875));
    await expect(tooltip).toBeHidden();
    await page.mouse.move(0, 0);
    await page.setViewportSize({ width: 390, height: 900 });
    await pair.scrollIntoViewIfNeeded();
    await expect(native).toHaveAttribute("data-render-status", "rendered");
    await pair.screenshot({ path: test.info().outputPath(`${kind}-mobile.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await pair.scrollIntoViewIfNeeded();
    await expect(native).toHaveAttribute("data-render-status", "rendered");
    await pair.screenshot({ path: test.info().outputPath(`${kind}-mobile-dark.png`) });
    await page.getByRole("button", { name: "Use light theme" }).click();
    await page.setViewportSize({ width: 1280, height: 900 });
  });
}

test.describe("high-DPI radar", () => {
  test.use({ deviceScaleFactor: 2 });
  test("radar uses device resolution while line keeps its performance default", async ({ page }) => {
    await page.goto("/compare");
    for (const [kind, ratio] of [["line", 1], ["radar", 2]] as const) {
      const pair = page.locator(`[data-comparison="${kind}"]`);
      await pair.scrollIntoViewIfNeeded();
      await expect(pair.locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered");
      await expect(async () => {
        const size = await pair.locator("canvas").evaluate(canvas => ({ width: canvas.width, cssWidth: canvas.getBoundingClientRect().width }));
        expect(size.width).toBe(Math.floor(size.cssWidth) * ratio);
      }).toPass({ timeout: 10_000 });
      if (kind === "radar") {
        const dots = pair.locator('[data-comparison-reference] .recharts-radar-dot');
        await expect(dots).toHaveCount(8);
        for (const dot of await dots.all()) await expect(dot).toHaveAttribute("fill-opacity", "1");
        await pair.screenshot({ path: test.info().outputPath("radar-retina.png") });
      }
    }
  });
});

for (const ratio of [0.75, 0.9, 1.25]) {
  test.describe(`radar at pixel ratio ${ratio}`, () => {
    test.use({ deviceScaleFactor: ratio });
    test("rendered vertex stays aligned with its CSS hover position", async ({ page }) => {
      await page.goto("/compare");
      const pair = page.locator('[data-comparison="radar"]');
      await pair.scrollIntoViewIfNeeded();
      const native = pair.locator('[data-slot="kvick-chart"]');
      await expect(native).toHaveAttribute("data-render-status", "rendered");
      const canvas = native.locator("canvas");
      const rect = (await canvas.boundingBox())!;
      const plot = (await native.locator("[data-example-plot]").boundingBox())!;
      const x = plot.x + plot.width / 2;
      const y = plot.y + plot.height / 2 - (Math.min(plot.width, plot.height) / 2 - 2) * 0.8 * 12 / 40;
      // Inspect the rendered bitmap, independently of the native picking coordinates.
      await expect(async () => {
        const png = (await canvas.screenshot()).toString("base64");
        const count = await page.evaluate(async ({ png, px, py, width, height }) => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: "image/png" }));
          const c = document.createElement("canvas"); c.width = bitmap.width; c.height = bitmap.height;
          const ctx = c.getContext("2d")!; ctx.drawImage(bitmap, 0, 0); bitmap.close();
          const tx = Math.round(px / width * c.width), ty = Math.round(py / height * c.height);
          const data = ctx.getImageData(tx - 2, ty - 2, 5, 5).data;
          let count = 0;
          for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 37) < 12 && Math.abs(data[i + 1] - 99) < 12 && Math.abs(data[i + 2] - 235) < 12) count++;
          return count;
        }, { png, px: x - rect.x, py: y - rect.y, width: rect.width, height: rect.height });
        expect(count).toBeGreaterThan(1);
      }).toPass({ timeout: 10_000 });
      await page.mouse.move(x, y);
      await expect(native.getByRole("tooltip")).toContainText("12");
      await page.mouse.move(0, 0);
      await pair.screenshot({ path: test.info().outputPath(`radar-${ratio}.png`) });
    });
  });
}

test("radar dots stay filled on hover and refresh resolution without a CSS resize", async ({ page }) => {
  await page.goto("/compare");
  const pair = page.locator('[data-comparison="radar"]');
  await pair.scrollIntoViewIfNeeded();
  const native = pair.locator('[data-slot="kvick-chart"]');
  await expect(native).toHaveAttribute("data-render-status", "rendered");
  const plot = (await native.locator('[data-example-plot]').boundingBox())!;
  const x = plot.x + plot.width / 2;
  const y = plot.y + plot.height / 2 - (Math.min(plot.width, plot.height) / 2 - 2) * 0.8 * 0.3;
  await page.mouse.move(x, y);
  const point = native.locator('.kvick-keyboard-cursor-point');
  await expect(point).toBeVisible();
  await expect(point).toHaveCSS("background-color", "rgb(37, 99, 235)");
  await expect(point).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
  await expect(point).toHaveCSS("border-top-width", "1px");
  await native.screenshot({ path: test.info().outputPath("radar-filled-hover.png") });
  const canvas = native.locator("canvas");
  const cssWidth = await canvas.evaluate(c => c.getBoundingClientRect().width);
  const viewport = page.viewportSize()!;
  const session = await page.context().newCDPSession(page);
  for (const dpr of [2, 0.9, 1]) {
    await session.send("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: dpr, mobile: false });
    await expect(async () => {
      const size = await canvas.evaluate(c => ({ width: c.width, cssWidth: c.getBoundingClientRect().width }));
      expect(size.cssWidth).toBe(cssWidth);
      expect(size.width).toBeCloseTo(Math.round(Math.floor(cssWidth) * dpr), 0);
    }).toPass({ timeout: 10_000 });
    await page.mouse.move(0, 0);
    await pair.screenshot({ path: test.info().outputPath(`radar-live-scale-${dpr}.png`) });
  }
});

test.describe("device-resolution canvas compositing", () => {
  test.use({ deviceScaleFactor: 0.9, viewport: { width: 1280, height: 900 } });
  test("fractional layout does not blur already antialiased radar strokes", async ({ page }) => {
    await page.goto("/compare");
    await page.addStyleTag({ content: "html { scrollbar-gutter: stable; }" });
    const pair = page.locator('[data-comparison="radar"]');
    await pair.scrollIntoViewIfNeeded();
    await expect(pair.locator('[data-render-status]')).toHaveAttribute("data-render-status", "rendered");
    const canvas = pair.locator("canvas");
    await expect(canvas).toHaveCSS("image-rendering", "pixelated");
    const width = await canvas.evaluate(c => c.getBoundingClientRect().width);
    expect(width % 1).not.toBe(0);
    const saturatedPixels = async () => {
      const png = (await canvas.screenshot()).toString("base64");
      return page.evaluate(async png => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: "image/png" }));
        const c = document.createElement("canvas"); c.width = bitmap.width; c.height = bitmap.height;
        const ctx = c.getContext("2d")!; ctx.drawImage(bitmap, 0, 0); bitmap.close();
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (Math.abs(data[i] - 37) < 12 && Math.abs(data[i + 1] - 99) < 12 && Math.abs(data[i + 2] - 235) < 12) count++;
        }
        return count;
      }, png);
    };
    const sharp = await saturatedPixels();
    await pair.screenshot({ path: test.info().outputPath("radar-90-percent-crisp.png") });
    await canvas.evaluate(c => c.style.imageRendering = "auto");
    const filtered = await saturatedPixels();
    await pair.screenshot({ path: test.info().outputPath("radar-90-percent-filtered.png") });
    // Bilinear resampling dilutes the solid center of the thin blue stroke.
    expect(sharp).toBeGreaterThan(filtered);
    await canvas.evaluate(c => c.style.imageRendering = "pixelated");
  });
});
