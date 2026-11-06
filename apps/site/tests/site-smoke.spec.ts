import { expect, test } from "@playwright/test";
import { RESIDENT_POINTS } from "../src/components/home-telemetry";

const formatCount = (value: number) => new Intl.NumberFormat("en-US").format(value);

test("presents the product and starts the real chart renderer", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "KvickChart — React charts with a Rust renderer",
    }),
  ).toBeAttached();
  await expect(
    page.getByRole("link", { name: "Build your first chart" }),
  ).toHaveAttribute("href", "/docs/start/your-first-chart");

  // The still is server-rendered, so the stage has the shape of the data before
  // any of the library has loaded.
  await expect(page.locator(".stage-poster path").first()).toBeVisible();

  const stage = page.locator(".stage-chart");
  await expect(stage.locator("canvas")).toBeVisible();
  await expect(stage).toHaveAttribute("data-render-status", "rendered", {
    timeout: 60_000,
  });
  await expect(stage.locator('[data-slot="kvick-chart-status"]')).toHaveCount(0);
  // The still gets out of the way once the renderer owns the pixels.
  await expect(page.locator(".stage-poster")).toHaveAttribute("data-hidden", "");
  // The readout is measured on this machine while the chart runs, not typed in.
  const readout = page.locator(".stage-readout");
  await expect(readout).toContainText(formatCount(RESIDENT_POINTS));
  await expect(readout.locator("div", { hasText: "page fps" }).locator("dd")).not.toHaveText("—");
  await expect(
    readout.locator("div", { hasText: "points in view" }).locator("dd"),
  ).not.toHaveText("—");

  // The chart is the product, so the test drives it rather than looking at it:
  // the whole run is on screen, and a drag moves the shared time axis.
  const axis = page.locator(".kvick-axis-ticks-bottom").first();
  const opening = await axis.innerText();
  const canvas = stage.locator("canvas");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3, { steps: 12 });
  await page.mouse.up();
  await expect(axis).not.toHaveText(opening);

  // Hovering reads values back out of the columns the worker holds.
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3);
  await expect(page.locator('[data-slot="kvick-chart-tooltip"]')).toContainText("°C");

  // Every channel is named next to its own swatch, and the names toggle series.
  await expect(page.locator(".stage-legend button")).toHaveCount(5);

  // Appending a run doubles the resident sample count.
  const resident = readout.locator("div", { hasText: "points resident" }).locator("dd");
  await expect(resident).toHaveText(formatCount(RESIDENT_POINTS));
  await page.locator(".stage-add").click();
  await expect(resident).toHaveText(formatCount(RESIDENT_POINTS * 2), { timeout: 60_000 });
  await expect(page.locator(".stage-add")).toBeEnabled();

  // The block index lists every registry block with its install name.
  await expect(page.locator(".home-blocks tbody tr")).toHaveCount(21);
  await expect(
    page.getByRole("link", { name: "Candlestick", exact: true }),
  ).toHaveAttribute("href", "/docs/components/candlestick");

  expect(pageErrors).toEqual([]);
});

test("renders navigable documentation and machine-readable text", async ({
  page,
  request,
}) => {
  await page.goto("/docs/start/overview");
  await expect(
    page.getByRole("heading", { level: 1, name: "Overview" }),
  ).toBeVisible();
  await expect(page.locator("[data-chart-example]")).toHaveCount(1);
  await expect(
    page.locator("[data-chart-example]").frameLocator("iframe").locator('[data-slot="kvick-chart"]'),
  ).toHaveAttribute("data-render-status", "rendered");

  await page.goto("/docs/api/transforms");
  await expect(
    page.getByRole("heading", { level: 2, name: "filter" }),
  ).toBeVisible();

  const llms = await request.get("/llms.txt");
  expect(llms.ok()).toBe(true);
  await expect(llms.text()).resolves.toContain("KvickChart documentation");
});

test("live example controls drive both the chart and the generated code", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/docs/charts/series-types");

  const example = page.locator('[data-live-example="mark-gallery"]');
  await expect(example.locator('[data-slot="kvick-chart"]')).toHaveAttribute(
    "data-render-status",
    "rendered",
  );

  const code = example.locator("[data-live-code]");
  await expect(code).toContainText('type: "line"');

  await example.getByRole("radio", { name: "Scatter", exact: true }).click();
  await expect(code).toContainText('type: "scatter"');
  await expect(example.locator(".line-changed").first()).toBeVisible();

  // Resetting returns both halves of the block to the authored state.
  await example.getByRole("button", { name: "Reset the example" }).click();
  await expect(code).toContainText('type: "line"');
  expect(pageErrors).toEqual([]);
});

test("the framework choice applies to every example and survives navigation", async ({
  page,
}) => {
  await page.goto("/docs/charts/series-types");
  const code = page
    .locator("[data-live-example]")
    .first()
    .locator("[data-live-code]");
  await expect(code).toContainText("useKvickChart");

  await page.getByRole("combobox", { name: "Example API" }).first().selectOption("javascript");
  await expect(code).toContainText("createKvickChartCore");

  await page.goto("/docs/data/transforms");
  await expect(page.getByRole("combobox", { name: "Example API" }).first()).toHaveValue("javascript");
});

test("live examples receive hover and wheel interaction through the canvas", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/docs/charts/series-types");

  const section = page.locator('[data-live-example="mark-gallery"]');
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
  await expect(
    section.locator('[data-slot="kvick-chart-tooltip"]'),
  ).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("runtime example applies resident data, style, visibility, and definition commands", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/docs/react/runtime-editing");

  const section = page.locator('[data-live-example="runtime-editing"]');
  await expect(section.locator('[data-slot="kvick-chart"]')).toHaveAttribute(
    "data-render-status",
    "rendered",
  );
  await section.scrollIntoViewIfNeeded();

  for (const [view, button, result] of [
    ["Append data", "Append 36", "Append 36: applied"],
    ["Replace data", "Replace values", "Replace value: applied"],
    ["Show & hide", "Hide line", "Visibility: applied"],
    ["Restyle", "Change color", "Style: applied"],
    ["Add a series", "Add scatter", "Add scatter: applied"],
  ] as const) {
    await section.getByRole("radio", { name: view, exact: true }).click();
    await section.getByRole("button", { name: button, exact: true }).click();
    await expect(section.locator("output")).toHaveText(result);
  }
  await expect(
    section.getByRole("button", { name: "Remove scatter", exact: true }),
  ).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("persists the dark theme and searches the headless index", async ({
  page,
}) => {
  await page.goto("/docs/start/overview");
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.getByRole("button", { name: "Search documentation" }).click();
  await page.getByPlaceholder("Search documentation").fill("streaming");
  await expect(
    page.getByRole("option", { name: /Updating and streaming/ }),
  ).toBeVisible();
});

test("the documented quick-start renders and receives canvas input", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/docs/start/headless");
  const example = page.locator('[data-live-example="first-chart"]');
  const canvas = example.getByLabel("Value over time", { exact: true });
  const chart = canvas.locator("..");
  const ticks = chart.getByRole("group", { name: "Time axis", exact: true });
  await chart.scrollIntoViewIfNeeded();
  await expect(
    ticks.locator(".kvick-axis-tick-label").first(),
  ).toBeVisible();
  await expect(
    chart.getByText(/^(Loading chart…|No data|Chart unavailable)$/),
  ).toHaveCount(0);
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  expect(box.height).toBeGreaterThan(200);
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
      center,
    ),
  ).toBe("CANVAS");
  await canvas.click();
  await expect(canvas).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(chart.getByRole("status")).not.toBeEmpty();
  const before = await ticks.innerText();
  await page.mouse.wheel(0, -240);
  await expect(ticks).not.toHaveText(before);
  expect(errors).toEqual([]);
});

test("native chart families render and expose keyboard inspection", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/docs/charts/native-types");
  const example = page.locator('[data-live-example="native-marks"]');
  const chart = example.locator('[data-slot="kvick-chart"]');
  for (const [kind, label] of [
    ["grouped", "Grouped bars"],
    ["stacked", "Stacked bars"],
    ["percent", "100% bars"],
    ["horizontal", "Horizontal bars"],
    ["pie", "Pie"],
    ["donut", "Donut"],
    ["heatmap", "Heatmap"],
    ["candlestick", "Candlestick"],
    ["ohlc", "OHLC"],
    ["boxplot", "Box plot"],
    ["errorbar", "Error bars"],
  ]) {
    await example.getByRole("radio", { name: label, exact: true }).click();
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
    await chart.screenshot({ path: `/tmp/kvick-native-${kind}.png` });
    await page.keyboard.press("Escape");
  }
  expect(errors).toEqual([]);
});

test("native examples keep dark backgrounds, visible legends, and compact mobile inspection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/docs/charts/native-types");
  await expect(page.locator("html")).toHaveClass(/dark/);
  const example = page.locator('[data-live-example="native-marks"]');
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

  await example.getByRole("radio", { name: "Donut", exact: true }).click();
  const swatch = chart
    .getByRole("list", { name: "Chart categories" })
    .locator("li span")
    .first();
  await expect(swatch).toHaveCSS("width", "8px");
  await expect(swatch).toHaveCSS("height", "8px");

  await example.getByRole("radio", { name: "Heatmap", exact: true }).click();
  const gradient = chart
    .getByLabel("Intensity: 0 to 100")
    .locator('[aria-hidden="true"]');
  await expect(gradient).toHaveCSS("height", "8px");
  await expect(gradient).toHaveCSS("background-image", /linear-gradient/);

  await example
    .getByRole("radio", { name: "Candlestick", exact: true })
    .click();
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
  await page.goto("/docs/charts/native-types");
  const example = page.locator('[data-live-example="native-marks"]');
  const chart = example.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await example.getByRole("radio", { name: "Grouped bars", exact: true }).click();
    await page.waitForTimeout(300);
    await example.getByRole("radio", { name: "Pie", exact: true }).click();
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
