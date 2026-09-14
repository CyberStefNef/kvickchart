import { expect, test, type Page } from "@playwright/test";

async function chartFor(page: Page, kind: string) {
  const pair = page.locator(`[data-comparison="${kind}"]`);
  await pair.scrollIntoViewIfNeeded();
  const chart = pair.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  return chart;
}

test("categorical hover shares readings and horizontal bars use category labels", async ({ page }) => {
  await page.goto("/compare");
  for (const kind of ["grouped", "stacked", "percent", "horizontal"]) {
    const chart = await chartFor(page, kind);
    const plot = (await chart.locator('[data-example-plot]').boundingBox())!;
    await page.mouse.move(plot.x + plot.width * (kind === "horizontal" ? 0.8 : 0.125), plot.y + plot.height * (kind === "horizontal" ? 0.125 : 0.15));
    const tooltip = chart.getByRole("tooltip");
    await expect(tooltip).toContainText("Jan");
    await expect(tooltip).toContainText("Actual");
    await expect(tooltip).toContainText("Forecast");
    await expect(tooltip).toContainText("12");
    await expect(tooltip).toContainText("8");
    await chart.screenshot({ path: test.info().outputPath(`${kind}-hover.png`) });
  }
});

test("line markers stay on data without default guides while tooltip follows pointer", async ({ page }) => {
  await page.goto("/compare");
  const chart = await chartFor(page, "line");
  const plot = (await chart.locator('[data-example-plot]').boundingBox())!;
  await page.mouse.move(plot.x + plot.width * 0.25, plot.y + plot.height * 0.6);
  const tooltip = chart.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveCSS("transition-property", /transform/);
  await expect(tooltip).toHaveCSS("transition-duration", "0.12s");
  const cursor = (await chart.locator('[data-slot="kvick-chart-cursor"]').boundingBox())!;
  expect(Math.abs(cursor.y - plot.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(cursor.height - plot.height)).toBeLessThanOrEqual(1);
  await expect(chart.locator('.kvick-keyboard-cursor-x, .kvick-keyboard-cursor-y')).toHaveCount(0);
  const marker = chart.locator('.kvick-keyboard-cursor-point');
  const before = (await marker.boundingBox())!;
  const text = await tooltip.innerText();
  const position = (await tooltip.boundingBox())!;
  expect(before.y).toBeLessThan(plot.y + plot.height * 0.4);
  await page.mouse.move(plot.x + plot.width * 0.25, plot.y + plot.height * 0.6 + 10);
  await expect(async () => expect((await tooltip.boundingBox())!.y).toBeCloseTo(position.y + 10, 0)).toPass();
  expect((await marker.boundingBox())!.y).toBe(before.y);
  expect(await tooltip.innerText()).toBe(text);
  await chart.screenshot({ path: test.info().outputPath("line-hover.png") });
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
});

test("scatter needs a nearby point and heatmap includes both coordinates", async ({ page }) => {
  await page.goto("/compare");
  const scatter = await chartFor(page, "scatter");
  const plot = (await scatter.locator('[data-example-plot]').boundingBox())!;
  await page.mouse.move(plot.x + plot.width * 0.5, plot.y + 5);
  await expect(scatter.getByRole("tooltip")).toHaveCount(0);
  const heatmap = await chartFor(page, "heatmap");
  const cells = (await heatmap.locator('[data-example-plot]').boundingBox())!;
  await page.mouse.move(cells.x + cells.width * 0.25, cells.y + cells.height * 0.75);
  await expect(heatmap.getByRole("tooltip")).toContainText("Mon · Morning");
  await expect(heatmap.getByRole("tooltip")).toContainText("Intensity");
  await expect(heatmap.getByRole("tooltip")).toContainText("10");
  await heatmap.screenshot({ path: test.info().outputPath("heatmap-hover.png") });
});

test("pinned inspection remains usable on a narrow chart", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/compare");
  const chart = await chartFor(page, "candlestick");
  await chart.locator('canvas').focus();
  await page.keyboard.press("Enter");
  await expect(chart.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("p");
  const tooltip = chart.getByRole("group", { name: "Pinned chart reading" });
  await expect(tooltip).toBeVisible();
  for (const label of ["Open", "Close", "Low", "High"]) await expect(tooltip.getByText(label, { exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tooltip).toBeVisible();
  const outer = (await chart.boundingBox())!, inner = (await tooltip.boundingBox())!;
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  await tooltip.getByRole('button', { name: 'Unpin chart reading' }).click();
  await expect(chart.locator('[data-pinned="true"]')).toHaveCount(0);
});

test("pointer presentation stays responsive while a data pick is pending", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/compare");
  const chart = await chartFor(page, "line");
  const plot = (await chart.locator('[data-example-plot]').boundingBox())!;
  await page.mouse.move(plot.x + plot.width * 0.25, plot.y + plot.height * 0.6);
  const tooltip = chart.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveCSS("transition-property", "none");
  const marker = chart.locator(".kvick-keyboard-cursor-point");
  const before = (await marker.boundingBox())!;
  const reading = await tooltip.innerText();
  const tooltipBefore = (await tooltip.boundingBox())!;

  // Test-only access to the mounted instance: stall the asynchronous renderer
  // boundary without adding a production debug API or changing native picking.
  await chart.evaluate(element => {
    const key = Object.keys(element).find(key => key.startsWith("__reactFiber$"))!;
    let fiber = (element as any)[key];
    while (fiber && !fiber.memoizedProps?.chart?.renderer) fiber = fiber.return;
    if (!fiber) throw new Error("Mounted chart instance not found");
    const renderer = fiber.memoizedProps.chart.renderer;
    const original = renderer.pick;
    let calls = 0;
    const pending: Array<() => void> = [];
    renderer.pick = (...args: unknown[]) => {
      calls++;
      return new Promise(resolve => pending.push(() => resolve(original(...args))));
    };
    (window as any).__hoverTest = {
      calls: () => calls,
      restore: () => { renderer.pick = original; pending.forEach(release => release()); },
    };
  });
  try {
    const start = plot.x + plot.width * 0.25;
    for (const delta of [3, 6, 9]) {
      await page.mouse.move(start + delta, plot.y + plot.height * 0.6 + delta);
      await expect(async () => {
        expect((await tooltip.boundingBox())!.x).toBeCloseTo(tooltipBefore.x + delta, 0);
      }).toPass();
    }
    expect(await tooltip.innerText()).toBe(reading);
    expect((await marker.boundingBox())!.x).toBe(before.x);
    expect(await page.evaluate(() => (window as any).__hoverTest.calls())).toBe(1);
  } finally {
    await page.evaluate(() => (window as any).__hoverTest.restore());
  }
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
});

test("mouse cursors follow plot capability and pan lifecycle", async ({ page }) => {
  await page.goto("/compare");
  const chart = await chartFor(page, "line");
  const canvas = chart.locator("canvas");
  const plot = (await chart.locator("[data-example-plot]").boundingBox())!;
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(bounds.x + 8, bounds.y + 8);
  await expect(canvas).toHaveCSS("cursor", "default");
  await page.mouse.move(plot.x + plot.width / 2, plot.y + plot.height / 2);
  await expect(canvas).toHaveCSS("cursor", "default");
  await page.mouse.down();
  await expect(canvas).toHaveCSS("cursor", "grabbing");
  await page.mouse.move(plot.x + plot.width / 2 + 12, plot.y + plot.height / 2);
  await expect(canvas).toHaveCSS("cursor", "grabbing");
  await page.mouse.up();
  await expect(canvas).toHaveCSS("cursor", "default");

  // Losing capture must not leave either the cursor or pan gesture active.
  await page.mouse.down();
  await expect(canvas).toHaveCSS("cursor", "grabbing");
  await canvas.dispatchEvent("lostpointercapture", { pointerId: 1, pointerType: "mouse" });
  await expect(canvas).toHaveCSS("cursor", "default");
  await page.mouse.up();

  const pie = await chartFor(page, "pie");
  const circle = (await pie.locator("[data-example-plot]").boundingBox())!;
  await page.mouse.move(circle.x + circle.width / 2, circle.y + circle.height / 2);
  await expect(pie.locator("canvas")).toHaveCSS("cursor", "default");
});

test("region tools use crosshairs only over the plot", async ({ page }) => {
  await page.goto("/compare");
  const chart = await chartFor(page, "line");
  const canvas = chart.locator("canvas");
  const plot = (await chart.locator("[data-example-plot]").boundingBox())!;
  // Exercise the public tool actions through the mounted provider.
  for (const tool of ["zoom", "select"]) {
    await canvas.evaluate((element, tool) => {
      const key = Object.keys(element).find(key => key.startsWith("__reactFiber$"))!;
      let fiber = (element as any)[key];
      while (fiber && !fiber.memoizedProps?.value?.setInteractionTool) fiber = fiber.return;
      if (!fiber) throw new Error("Chart provider not found");
      fiber.memoizedProps.value.setInteractionTool(tool);
    }, tool);
    await page.mouse.move(plot.x + plot.width / 2, plot.y + plot.height / 2);
    await expect(canvas).toHaveCSS("cursor", "crosshair");
    await page.mouse.down();
    await page.mouse.move(plot.x + plot.width / 2 + 10, plot.y + plot.height / 2 + 10);
    await expect(canvas).toHaveCSS("cursor", "crosshair");
    await canvas.dispatchEvent("pointercancel", { pointerId: 1, pointerType: "mouse" });
    await page.mouse.up();
    const bounds = (await canvas.boundingBox())!;
    await page.mouse.move(bounds.x + 8, bounds.y + 8);
    await expect(canvas).toHaveCSS("cursor", "default");
  }
});


test("comparison cards use an arrow at rest and retain panning", async ({ page }) => {
  await page.goto("/compare");
  for (const kind of ["line", "grouped", "pie"]) {
    const chart = await chartFor(page, kind);
    const canvas = chart.locator("canvas");
    const plot = (await chart.locator("[data-example-plot]").boundingBox())!;
    await page.mouse.move(plot.x + plot.width * 0.4, plot.y + plot.height * 0.4);
    await expect(canvas).toHaveCSS("cursor", "default");
    await expect(chart.getByRole("tooltip")).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(plot.x + plot.width * 0.45, plot.y + plot.height * 0.4);
    await expect(canvas).toHaveCSS("cursor", kind === "pie" ? "default" : "grabbing");
    await page.mouse.up();
  }
});

test("tooltip appears in place on first entry and re-entry without flying from a corner", async ({ page }) => {
  await page.goto("/compare");
  const chart = await chartFor(page, "line");
  const plot = (await chart.locator("[data-example-plot]").boundingBox())!;
  for (let entry = 0; entry < 2; entry++) {
    await page.mouse.move(0, 0);
    await expect(chart.getByRole("tooltip")).toHaveCount(0);
    await chart.evaluate(element => {
      const recording = { positions: [] as Array<{ x: number; y: number }>, frame: 0 };
      (window as any).__tooltipEntry = recording;
      const sample = () => {
        const tooltip = element.querySelector('[role="tooltip"]');
        if (tooltip) {
          const rect = tooltip.getBoundingClientRect();
          recording.positions.push({ x: rect.x, y: rect.y });
        }
        recording.frame = requestAnimationFrame(sample);
      };
      recording.frame = requestAnimationFrame(sample);
    });
    await page.mouse.move(plot.x + plot.width * 0.65, plot.y + plot.height * 0.65);
    await expect(chart.getByRole("tooltip")).toBeVisible();
    const positions = await page.evaluate(async () => {
      // Observe both the first paint and the period where movement easing
      // would have exposed an unwanted entrance transition.
      await new Promise<void>(resolve => {
        let frames = 0;
        const next = () => ++frames >= 12 ? resolve() : requestAnimationFrame(next);
        requestAnimationFrame(next);
      });
      const recording = (window as any).__tooltipEntry;
      cancelAnimationFrame(recording.frame);
      return recording.positions as Array<{ x: number; y: number }>;
    });
    expect(positions.length).toBeGreaterThan(2);
    const final = positions.at(-1)!;
    expect(final.x).toBeGreaterThan(plot.x + plot.width * 0.4);
    for (const position of positions) {
      expect(Math.abs(position.x - final.x)).toBeLessThan(1);
      expect(Math.abs(position.y - final.y)).toBeLessThan(1);
    }
    await expect(chart.locator(".kvick-keyboard-cursor-x, .kvick-keyboard-cursor-y")).toHaveCount(0);
  }
});
