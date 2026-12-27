import { expect, test, type Page } from "@playwright/test";
import { colorToHex } from "@kvickchart/core";
import { exampleTheme } from "../src/marks/theme";

async function markFor(page: Page, kind: string) {
  const section = page.locator(`[data-mark="${kind}"]`);
  await section.scrollIntoViewIfNeeded();
  const chart = section.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  return { section, chart };
}

test("native translucent fills match CSS compositing on light and dark backgrounds", async ({ page }) => {
  test.setTimeout(60_000);
  const cases = [
    { kind: "area", rgb: [37, 99, 235], alpha: 0.25 },
    { kind: "scatter", rgb: [96, 165, 250], alpha: 0.9 },
    { kind: "boxplot", rgb: [37, 99, 235], alpha: 0.35 },
  ];
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode });
    await page.goto("/marks");
    if (mode === "dark") await expect(page.locator("html")).toHaveClass(/dark/);
    else await expect(page.locator("html")).not.toHaveClass(/dark/);
    for (const { kind, rgb, alpha } of cases) {
      const { chart } = await markFor(page, kind);
      const background = await page.evaluate((color) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      }, colorToHex(exampleTheme(mode).background!));
        const expected = rgb.map((channel, i) => Math.round(channel * alpha + background[i] * (1 - alpha)));
        // The worker's rendered acknowledgement can precede browser composition.
        await expect(async () => {
          const png = (await chart.screenshot({ path: test.info().outputPath(`${mode}-${kind}.png`) })).toString("base64");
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
          expect(matchingPixels, `${mode} ${kind}: expected CSS fill ${expected}`).toBeGreaterThan(100);
        }).toPass({ timeout: 10_000, intervals: [100, 250, 500] });
    }
  }
});

test("bar radius and area gradient settings change the drawing", async ({ page }) => {
  await page.goto("/marks");
  const { section: bar, chart: bars } = await markFor(page, "bar");
  const slider = bar.getByRole("slider", { name: "Bar radius" });
  await slider.fill("0");
  await page.waitForTimeout(250);
  const square = await bars.screenshot();
  // 2px, because on bars this narrow every radius from 4px, the initial one,
  // looks the same. A slow first draw would then never differ from the last.
  await slider.fill("2");
  await expect(async () => expect(await bars.screenshot()).not.toEqual(square)).toPass();
  const { section: area, chart: areas } = await markFor(page, "area");
  await page.waitForTimeout(250);
  const solid = await areas.screenshot();
  await area.getByRole("checkbox", { name: "Gradient fill" }).check();
  await expect(async () => expect(await areas.screenshot()).not.toEqual(solid)).toPass();
});

test("mobile heatmap labels, legend, and footer have separate space", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/marks");
  const { section, chart } = await markFor(page, "heatmap");
  const tick = await chart.locator('.kvick-axis-ticks-bottom').boundingBox();
  const legend = await chart.locator('[aria-label="Intensity: 0 to 100"]').boundingBox();
  const footer = await chart.getByText("Monday–Tuesday · Two sessions daily", { exact: true }).boundingBox();
  expect(tick!.y + tick!.height).toBeLessThan(legend!.y);
  expect(legend!.y + legend!.height).toBeLessThan(footer!.y);
  await section.screenshot({ path: test.info().outputPath("mobile-heatmap.png") });
});

test("grouped bars keep the configured inner gap", async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/marks");
  for (const kind of ["grouped", "horizontal"]) {
    const { section, chart } = await markFor(page, kind);
    for (const gap of [4, 12, 0]) {
      await section.getByRole("slider", { name: "Bar gap" }).fill(String(gap));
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
    await section.getByRole("slider", { name: "Bar gap" }).fill("4");
    await section.screenshot({ path: test.info().outputPath(`${kind}-spacing.png`) });
  }
});

for (const kind of ["radar", "radial"]) {
  test(`${kind} hover follows marks, leaves tracks empty, and fits mobile`, async ({ page }) => {
    await page.addInitScript(() => {
      const NativeObserver = window.IntersectionObserver;
      window.IntersectionObserver = class extends NativeObserver {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          super((entries, observer) => {
            const current = entries.at(-1);
            if (current?.isIntersecting && current.target.hasAttribute("data-mark")) {
              // Reproduce a native exit followed by re-entry in one delivery.
              const exited = new Proxy(current, {
                get(target, property) {
                  return property === "isIntersecting" ? false : Reflect.get(target, property, target);
                },
              });
              callback([exited, ...entries], observer);
            } else callback(entries, observer);
          }, options);
        }
      };
    });
    await page.goto("/marks");
    const pair = page.locator(`[data-mark="${kind}"]`);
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
    await page.emulateMedia({ colorScheme: "dark" });
    await pair.scrollIntoViewIfNeeded();
    await expect(native).toHaveAttribute("data-render-status", "rendered");
    await pair.screenshot({ path: test.info().outputPath(`${kind}-mobile-dark.png`) });
  });
}

test.describe("high-DPI radar", () => {
  test.use({ deviceScaleFactor: 2 });
  test("radar uses device resolution while line keeps its performance default", async ({ page }) => {
    await page.goto("/marks");
    for (const [kind, ratio] of [["line", 1], ["radar", 2]] as const) {
      const pair = page.locator(`[data-mark="${kind}"]`);
      await pair.scrollIntoViewIfNeeded();
      await expect(pair.locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered");
      await expect(async () => {
        const size = await pair.locator("canvas").evaluate(canvas => ({ width: canvas.width, cssWidth: canvas.getBoundingClientRect().width }));
        expect(size.width).toBe(Math.floor(size.cssWidth) * ratio);
      }).toPass({ timeout: 10_000 });
    }
  });
});

test.describe("radar at a fractional pixel ratio", () => {
  test.use({ deviceScaleFactor: 1.25 });
  test("rendered vertex stays aligned with its CSS hover position", async ({ page }) => {
    await page.goto("/marks");
    const pair = page.locator('[data-mark="radar"]');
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
    await pair.screenshot({ path: test.info().outputPath("radar-1.25.png") });
  });
});

test("radar dots stay filled on hover and refresh resolution when the pixel ratio changes", async ({ page }) => {
  await page.goto("/marks");
  const pair = page.locator('[data-mark="radar"]');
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
  // The ring has the page's own ground, so that the dot stands clear of the line.
  await expect(point).not.toHaveCSS("border-top-color", "rgb(37, 99, 235)");
  await expect(point).toHaveCSS("border-top-width", "2px");
  await native.screenshot({ path: test.info().outputPath("radar-filled-hover.png") });
  const canvas = native.locator("canvas");
  const viewport = page.viewportSize()!;
  const session = await page.context().newCDPSession(page);
  for (const [index, dpr] of [2, 0.9, 1].entries()) {
    // Chromium reports an emulated ratio to the page only when the viewport changes as well.
    await session.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width + index + 1, height: viewport.height, deviceScaleFactor: dpr, mobile: false,
    });
    await expect(async () => {
      const size = await canvas.evaluate(c => ({ width: c.width, cssWidth: c.getBoundingClientRect().width }));
      expect(size.width).toBeCloseTo(Math.round(Math.floor(size.cssWidth) * dpr), 0);
    }).toPass({ timeout: 10_000 });
    await page.mouse.move(0, 0);
    await pair.screenshot({ path: test.info().outputPath(`radar-live-scale-${dpr}.png`) });
  }
});

test("native chart families render and expose keyboard inspection", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/marks?switch=1");
  const example = page.locator('[data-mark="switch"]');
  const chart = example.locator('[data-slot="kvick-chart"]');
  for (const kind of ["grouped", "stacked", "percent", "horizontal", "pie", "donut", "heatmap", "candlestick", "ohlc", "boxplot", "errorbar"]) {
    await example.getByRole("combobox").selectOption(kind);
    await expect(chart).toHaveAttribute("data-kind", kind);
    await expect(chart).toHaveAttribute("data-render-status", "rendered");
    await expect(chart.locator('[data-slot="kvick-chart-status"]')).toHaveCount(
      0,
    );
    const canvas = chart.getByLabel(`${kind} chart`, { exact: true });
    await canvas.scrollIntoViewIfNeeded();
    await canvas.focus();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    const tooltip = chart.locator('[data-slot="kvick-chart-tooltip"]');
    await expect(tooltip).toBeVisible();
    if (kind === "heatmap") await expect(tooltip).toContainText("Intensity");
    if (kind === "donut") await expect(tooltip).toContainText("Share");
    if (kind === "candlestick") await expect(tooltip).toContainText("Open");
    if (kind === "boxplot")
      await expect(tooltip).toContainText("Lower quartile");
    await chart.screenshot({ path: test.info().outputPath(`${kind}.png`) });
    await page.keyboard.press("Escape");
  }
  expect(errors).toEqual([]);
});

test("native examples keep dark backgrounds, visible legends, and compact mobile inspection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/marks?switch=1");
  await expect(page.locator("html")).toHaveClass(/dark/);
  const example = page.locator('[data-mark="switch"]');
  const chart = example.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  const png = await chart.screenshot();
  const background = await page.evaluate(async (png) => {
    const bitmap = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${png}`)).blob(),
    );
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const pixel = [...context.getImageData(10, 10, 1, 1).data];
    bitmap.close();
    return pixel;
  }, png.toString("base64"));
  expect(Math.max(...background.slice(0, 3))).toBeLessThan(60);

  await example.getByRole("combobox").selectOption("donut");
  const swatch = chart
    .getByRole("list", { name: "Chart categories" })
    .locator("li span")
    .first();
  await expect(swatch).toHaveCSS("width", "8px");
  await expect(swatch).toHaveCSS("height", "8px");

  await example.getByRole("combobox").selectOption("heatmap");
  const gradient = chart
    .getByLabel("Intensity: 0 to 100")
    .locator('[aria-hidden="true"]');
  await expect(gradient).toHaveCSS("height", "8px");
  await expect(gradient).toHaveCSS("background-image", /linear-gradient/);

  await example.getByRole("combobox").selectOption("candlestick");
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  await chart.locator("canvas").focus();
  await page.keyboard.press("Enter");
  const tooltip = chart.locator('[data-slot="kvick-chart-tooltip"]');
  for (const label of ["Open", "Close", "Low", "High"])
    await expect(tooltip.getByText(label, { exact: true })).toBeVisible();
  expect(
    await tooltip.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  const outer = (await chart.boundingBox())!;
  const inner = (await tooltip.boundingBox())!;
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
});

test("pie shared edges stay collinear and chart switches clear outside the plot", async ({ page }) => {
  await page.goto("/marks?switch=1");
  const example = page.locator('[data-mark="switch"]');
  const chart = example.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await example.getByRole("combobox").selectOption("grouped");
    await page.waitForTimeout(300);
    await example.getByRole("combobox").selectOption("pie");
    await expect(chart).toHaveAttribute("data-kind", "pie");
    await expect(chart).toHaveAttribute("data-render-status", "rendered");
    await chart.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const frame = await chart.evaluate((root) => {
      const r = root.getBoundingClientRect();
      const p = root.querySelector("[data-example-plot]")!.getBoundingClientRect();
      const c = root.querySelector("canvas")!.getBoundingClientRect();
      return {
        cx: p.x - r.x + p.width / 2 + c.x - r.x + r.x - Math.floor(r.x),
        cy: p.y - r.y + p.height / 2 + c.y - r.y + r.y - Math.floor(r.y),
        bottom: p.bottom - r.top,
      };
    });
    const png = (await chart.screenshot({ path: test.info().outputPath(`pie-boundary-${width}.png`) })).toString("base64");
    const result = await page.evaluate(async ({ png, frame }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const colors = [[37, 99, 235], [96, 165, 250], [147, 197, 253], [30, 58, 138]];
      const angle = -Math.PI / 2 + 12 / 84 * 2 * Math.PI;
      const mismatches: number[][] = [];
      // The two halves of this boundary must lie on one diameter, even close
      // to the junction. Test both sides against the actual raster colors.
      for (const along of [-32, -16, -8, -4, 4, 8, 16, 32]) {
        for (const side of [-1, 1]) {
          const x = Math.floor(frame.cx + along * Math.cos(angle) - side * 1.5 * Math.sin(angle));
          const y = Math.floor(frame.cy + along * Math.sin(angle) + side * 1.5 * Math.cos(angle));
          const pixel = ctx.getImageData(x, y, 1, 1).data;
          const distances = colors.map((color) => color.reduce((sum, channel, i) => sum + (channel - pixel[i]) ** 2, 0));
          const actual = distances.indexOf(Math.min(...distances));
          const expected = along > 0 ? (side > 0 ? 1 : 0) : (side > 0 ? 2 : 3);
          if (actual !== expected) mismatches.push([x, y, actual, expected]);
        }
      }
      // A WebGL multisample resolve must clear the old bar pixels outside the
      // new pane too. This band lies above the DOM legend and footer.
      const band = ctx.getImageData(8, Math.ceil(frame.bottom) + 2, canvas.width - 16, 6).data;
      let saturated = 0;
      for (let i = 0; i < band.length; i += 4) {
        if (Math.max(band[i], band[i + 1], band[i + 2]) - Math.min(band[i], band[i + 1], band[i + 2]) > 30) saturated++;
      }
      return { mismatches, saturated };
    }, { png, frame });
    expect(result.mismatches).toEqual([]);
    expect(result.saturated).toBe(0);
  }
});
