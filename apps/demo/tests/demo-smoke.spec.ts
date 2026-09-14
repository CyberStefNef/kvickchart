import { expect, test, type Page } from "@playwright/test";

type CanvasSample =
  | {
      readonly readable: true;
      readonly width: number;
      readonly height: number;
      readonly nonWhite: number;
    }
  | {
      readonly readable: false;
      readonly reason: string;
      readonly width?: number;
      readonly height?: number;
    };

type CanvasColorFilter = {
  readonly blueMax?: number;
  readonly blueMin?: number;
  readonly greenMax?: number;
  readonly greenMin?: number;
  readonly redMax?: number;
  readonly redMin?: number;
};

test("renders the worker chart and handles demo interactions", async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await page.goto("/");
  await expectRendererReady(page);

  await expectCanvasPainted(page);
  await expectAxisLabelsClearTicks(page, "main");
  await expectRenderedPointIndicator(page);

  const mainPlot = await page.locator(".plot-area").first().boundingBox();
  expect(mainPlot).not.toBeNull();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.55,
    mainPlot!.y + mainPlot!.height * 0.45,
  );
  await expect(page.locator(".hover-row")).toHaveCount(4);
  await expect(page.locator(".hover-overlay[data-hover-guide='vertical']")).toHaveCount(1);
  await expect(page.locator(".hover-line.vertical")).toHaveCount(1);
  await expect(page.locator(".hover-line.horizontal")).toHaveCount(0);

  await page.getByLabel("Hover tolerance").fill("128");
  await page.getByLabel("Hover guide").click();
  await page.getByRole("option", { name: "Point" }).click();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.55,
    mainPlot!.y + mainPlot!.height * 0.45,
  );
  await expect(page.locator(".hover-overlay[data-hover-guide='point']")).toHaveCount(1);
  await expect(page.locator(".hover-line")).toHaveCount(0);
  await expect(page.locator(".hover-anchor")).toHaveCount(1);
  await page.getByLabel("Hover mode").click();
  await page.getByRole("option", { name: "Nearest" }).click();
  await expect(page.getByLabel("Hover scope")).toBeDisabled();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.52,
    mainPlot!.y + mainPlot!.height * 0.48,
  );
  await expect(page.locator(".hover-row")).toHaveCount(1);
  await page.getByLabel("Hover mode").click();
  await page.getByRole("option", { name: "X" }).click();
  await expect(page.getByLabel("Hover scope")).toBeEnabled();
  await expect(page.getByLabel("Hover tolerance")).not.toHaveAttribute("max");
  await page.getByLabel("Hover scope").click();
  await page.getByRole("option", { name: "Axis" }).click();
  await expect(page.getByLabel("Hover scope")).toContainText("Axis");
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.55,
    mainPlot!.y + mainPlot!.height * 0.45,
  );

  const externalDomain = page.locator(".external-domain-meter");
  await expect(externalDomain).toHaveAttribute("data-external-time-domain", "data");
  await page.locator("canvas").first().focus();
  await page.mouse.wheel(0, -240);
  await expect(externalDomain).not.toHaveAttribute("data-external-time-domain", "data");
  await expect(externalDomain).toHaveAttribute("data-external-time-source", "fixed");
  await expectRendererReady(page);

  await page.getByRole("tab", { name: "Layout" }).click();
  await page.getByRole("button", { name: "Add pane" }).click();
  await expect(page.getByText("Add power pane: applied")).toBeVisible();
  await page.getByLabel("New pane source").click();
  await page.getByRole("option", { name: "pressure" }).click();
  await page.getByRole("button", { name: "Add pane" }).click();
  await expect(page.getByText("Add pressure pane: applied")).toBeVisible();
  await expect(page.locator(".pane-grid")).toHaveCount(3);
  await expectRendererReady(page);
  await page.getByLabel("pane-2 pane height").fill("180");
  await expect(page.locator('[data-demo-pane-id="pane-2"]')).toHaveCSS("min-height", "180px");
  const pressurePanePlot = await page.locator('[data-demo-pane-id="pane-2"] .plot-area').boundingBox();
  expect(pressurePanePlot?.width).toBeGreaterThan(0);
  expect(pressurePanePlot?.height).toBeGreaterThan(0);
  await dragPaneToDropIndex(page, "pane-2", 1);
  await expect
    .poll(() =>
      page
        .locator("[data-demo-pane-id]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-demo-pane-id"))),
    )
    .toEqual(["main", "pane-2", "pane-1"]);
  await expectRendererReady(page);
  await expectCanvasRegionPainted(page, '[data-demo-pane-id="pane-2"] .plot-area');
  await dragPaneToDropIndex(page, "pane-1", 0);
  await expect
    .poll(() =>
      page
        .locator("[data-demo-pane-id]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-demo-pane-id"))),
    )
    .toEqual(["pane-1", "main", "pane-2"]);
  await expectRendererReady(page);
  await expectCanvasRegionPainted(page, '[data-demo-pane-id="pane-1"] .plot-area');
  await expectCanvasRegionColorPixels(page, '[data-demo-pane-id="pane-1"] .plot-area', {
    blueMax: 120,
    greenMin: 140,
    redMin: 180,
  });
  const mainPanePlot = page.locator('[data-demo-pane-id="main"] .plot-area');
  await mainPanePlot.scrollIntoViewIfNeeded();
  const updatedMainPlot = await mainPanePlot.boundingBox();
  expect(updatedMainPlot).not.toBeNull();
  await page.mouse.move(
    updatedMainPlot!.x + updatedMainPlot!.width * 0.55,
    updatedMainPlot!.y + updatedMainPlot!.height * 0.45,
  );
  await expect(page.locator(".hover-overlay[data-hover-guide='point']")).toHaveCount(3);

  await page.getByRole("tab", { name: "Data" }).click();
  const sampleCount = page.getByLabel("Sample count");
  await expect(sampleCount).not.toHaveAttribute("max");
  await sampleCount.fill("1200");
  await page.getByRole("button", { name: "Apply data size" }).click();
  await expect(page.getByText("Set sample count: applied")).toBeVisible();
  await expectRendererReady(page);

  await page.getByRole("tab", { name: "State" }).click();
  await page.getByRole("button", { name: "Select window" }).click();
  await expect(page.locator('[data-selection-id="demo-time-window"]')).toHaveCount(3);
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.locator('[data-selection-id="demo-time-window"]')).toHaveCount(0);
  await expect(page.locator("[data-axis-id]")).not.toHaveCount(0);

  await expectCanvasPainted(page);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("renders a pane moved above the main workspace before resize", async ({ page }) => {
  await page.goto("/");
  await expectRendererReady(page);

  await page.getByRole("tab", { name: "Layout" }).click();
  await page.getByRole("button", { name: "Add pane" }).click();
  await expect(page.getByText("Add power pane: applied")).toBeVisible();
  await expectRendererReady(page);

  await dragPaneToDropIndex(page, "pane-1", 0);
  await expect
    .poll(() =>
      page
        .locator("[data-demo-pane-id]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-demo-pane-id"))),
    )
    .toEqual(["pane-1", "main"]);
  await expectRendererReady(page);
  await expectCanvasRegionColorPixels(page, '[data-demo-pane-id="pane-1"] .plot-area', {
    blueMax: 120,
    greenMin: 140,
    redMin: 180,
  });
});

test("can hide axes that have no visible series contributors", async ({ page }) => {
  await page.goto("/");
  await expectRendererReady(page);

  const powerTicks = page.locator(
    '.kvick-axis-ticks[data-pane-id="main"][data-axis-id="powerAxis"] .kvick-axis-tick-label',
  );
  const powerLabel = page.locator(
    '.kvick-axis-label[data-pane-id="main"][data-axis-id="powerAxis"]',
  );
  await expect(powerTicks).not.toHaveCount(0);
  await expect(powerLabel).toHaveCount(1);

  await page.getByRole("button", { name: /^power$/ }).click();
  await expect(page.getByText("Toggle power: applied")).toBeVisible();
  await expectRendererReady(page);
  await expect(powerTicks).toHaveCount(0);
  await expect(powerLabel).toHaveCount(0);

  await page.getByRole("button", { name: /^power$/ }).click();
  await expect(page.getByText("Toggle power: applied")).toBeVisible();
  await expectRendererReady(page);
  await expect(powerTicks).not.toHaveCount(0);
  await expect(powerLabel).toHaveCount(1);
});

test("supports keyboard data inspection and viewport controls", async ({ page }) => {
  await page.goto("/");
  await expectRendererReady(page);

  const surface = page.locator("canvas").first();
  await expect(surface).toHaveAttribute("tabindex", "0");
  await expect(surface).toHaveAttribute(
    "aria-label",
    "Environmental and power time-series analysis chart",
  );
  await expect(surface).toHaveAttribute("aria-describedby", /.+/);
  await expect(surface).toHaveAttribute("aria-keyshortcuts", /ArrowLeft/);

  await surface.focus();
  await expect(page.getByText("Chart focused. Press Enter to explore data")).toBeAttached();
  await expect(surface).toHaveAttribute("data-exploring", "false");

  await page.keyboard.press("Home");
  await expect(page.locator(".hover-readout")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(surface).toHaveAttribute("data-exploring", "true");

  await page.keyboard.press("Home");
  await expect(page.locator(".hover-readout")).toBeVisible();
  const firstTime = await page.locator(".hover-time").textContent();
  const firstSeries = await page.locator(".hover-row span").textContent();

  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => page.locator(".hover-time").textContent())
    .not.toBe(firstTime);

  await page.keyboard.press("ArrowDown");
  await expect
    .poll(() => page.locator(".hover-row span").textContent())
    .not.toBe(firstSeries);

  const externalDomain = page.locator(".external-domain-meter");
  await expect(externalDomain).toHaveAttribute("data-external-time-domain", "data");
  await page.keyboard.press("+");
  await expect(externalDomain).toHaveAttribute("data-external-time-source", "fixed");
  await expectRendererReady(page);

  const pannedTicks = await axisTickPositions(page, "main", "timeAxis");
  await page.keyboard.press("Control+ArrowRight");
  await expect
    .poll(() => axisTickPositions(page, "main", "timeAxis"))
    .not.toEqual(pannedTicks);

  await page.keyboard.press("0");
  await expect(externalDomain).toHaveAttribute("data-external-time-domain", "data");
  await page.keyboard.press("Escape");
  await expect(surface).toHaveAttribute("data-exploring", "false");
  await expect(page.locator(".hover-readout")).toHaveCount(0);
});

test("pins inspection, highlights a series, and supports touch taps", async ({ page }) => {
  await page.goto("/");
  await expectRendererReady(page);

  const surface = page.locator("canvas").first();
  const mainPlot = await page.locator('[data-demo-pane-id="main"] .plot-area').boundingBox();
  expect(mainPlot).not.toBeNull();

  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.92,
    mainPlot!.y + mainPlot!.height * 0.9,
  );
  await expect(page.locator(".hover-row")).toHaveCount(4);
  await surface.focus();
  await page.keyboard.press("p");
  await expect(page.locator('.hover-overlay[data-pinned="true"]')).toHaveCount(1);

  const readout = page.locator(".hover-readout");
  const readoutBox = await readout.boundingBox();
  expect(readoutBox).not.toBeNull();
  expect(readoutBox!.x).toBeGreaterThanOrEqual(mainPlot!.x);
  expect(readoutBox!.x + readoutBox!.width).toBeLessThanOrEqual(
    mainPlot!.x + mainPlot!.width,
  );
  expect(readoutBox!.y).toBeGreaterThanOrEqual(mainPlot!.y);
  expect(readoutBox!.y + readoutBox!.height).toBeLessThanOrEqual(
    mainPlot!.y + mainPlot!.height,
  );
  await expect(readout).toContainText(/deg C|bar|kW/);

  await page.mouse.move(2, 2);
  await expect(page.locator('.hover-overlay[data-pinned="true"]')).toHaveCount(1);
  const highlight = page.getByRole("button", { name: /Highlight / }).first();
  await highlight.hover();
  await expect(highlight).toHaveAttribute("data-emphasized", "true");
  await expectRendererReady(page);

  await page.getByRole("button", { name: "Unpin chart reading" }).click();
  await expect(page.locator(".hover-readout")).toHaveCount(0);
  await expect(surface).toBeFocused();

  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("p");
  await expect(page.locator('.hover-overlay[data-pinned="true"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator('.hover-overlay[data-pinned="true"]')).toHaveCount(0);
  await expect(surface).toHaveAttribute("data-exploring", "true");
  await page.keyboard.press("Escape");

  const touchDispatch = await page.evaluate(
    ({ x, y }) => {
      const canvas = document.querySelector("canvas");
      if (!(canvas instanceof HTMLCanvasElement)) {
        throw new Error("Missing chart canvas");
      }
      const downAccepted = canvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          cancelable: true,
          clientX: x,
          clientY: y,
          pointerId: 41,
          pointerType: "touch",
        }),
      );
      const upAccepted = canvas.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          cancelable: true,
          clientX: x,
          clientY: y,
          pointerId: 41,
          pointerType: "touch",
        }),
      );
      return { downAccepted, upAccepted };
    },
    {
      x: mainPlot!.x + mainPlot!.width * 0.5,
      y: mainPlot!.y + mainPlot!.height * 0.5,
    },
  );
  expect(touchDispatch.downAccepted).toBe(true);
  expect(touchDispatch.upAccepted).toBe(false);
  await expect(page.locator('.hover-overlay[data-pinned="true"]')).toHaveCount(1);
});

test("supports explicit box zoom and pointer interval selection tools", async ({ page }) => {
  await page.goto("/?tool=select");
  await expectRendererReady(page);

  const surface = page.locator("canvas").first();
  let mainPlot = await page.locator('[data-demo-pane-id="main"] .plot-area').boundingBox();
  expect(mainPlot).not.toBeNull();

  await expect(surface).toHaveAttribute("data-interaction-tool", "select");
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.2,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await page.mouse.down();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.45,
    mainPlot!.y + mainPlot!.height * 0.5,
    { steps: 4 },
  );
  await expect(page.locator(".kvick-interaction-preview")).toHaveAttribute(
    "data-kind",
    "select",
  );
  await page.mouse.up();
  await page.waitForTimeout(250);
  await expectRendererReady(page);
  await expect(
    page.locator(".kvick-selection-overlay [data-selection-id]"),
  ).toHaveCount(1);
  await expect(page.locator(".kvick-interaction-preview")).toHaveCount(0);

  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.mouse.click(
    mainPlot!.x + mainPlot!.width * 0.55,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await expect(page.locator(".kvick-interaction-preview")).toHaveAttribute(
    "data-anchored",
    "true",
  );
  await page.mouse.click(
    mainPlot!.x + mainPlot!.width * 0.75,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await expect(
    page.locator(".kvick-selection-overlay [data-selection-id]"),
  ).toHaveCount(1);

  await page.goto("/?tool=zoom");
  await expectRendererReady(page);
  mainPlot = await page.locator('[data-demo-pane-id="main"] .plot-area').boundingBox();
  expect(mainPlot).not.toBeNull();
  const externalDomain = page.locator(".external-domain-meter");
  await expect(externalDomain).toHaveAttribute("data-external-time-domain", "data");
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.25,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await page.mouse.down();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.65,
    mainPlot!.y + mainPlot!.height * 0.5,
    { steps: 4 },
  );
  await page.mouse.up();
  await expect(externalDomain).toHaveAttribute("data-external-time-source", "fixed");
});

test("supports interval selection without a pointer drag", async ({ page }) => {
  await page.goto("/");
  await expectRendererReady(page);

  const surface = page.locator("canvas").first();
  await surface.focus();
  await page.keyboard.press("s");
  await expect(surface).toHaveAttribute("data-interaction-tool", "select");
  await expect(page.locator(".kvick-interaction-preview")).toHaveAttribute(
    "data-kind",
    "select",
  );
  await expect(page.locator(".kvick-interaction-preview")).toHaveAttribute(
    "data-anchored",
    "true",
  );

  await page.keyboard.press("ArrowRight");
  await page.keyboard.down("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.up("Space");

  await expect(
    page.locator(".kvick-selection-overlay [data-selection-id]"),
  ).toHaveCount(1);
  await expect(page.locator(".kvick-interaction-preview")).toHaveCount(0);

  await page.keyboard.press("s");
  await expect(page.locator(".kvick-interaction-preview")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".kvick-interaction-preview")).toHaveCount(0);
});

test("restores the renderer when the page returns from the back/forward cache", async ({
  page,
}) => {
  await page.goto("/");
  await expectRendererReady(page);

  const root = page.locator(".chart-root").first();
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
  );
  await expect(root).toHaveAttribute("data-surface-status", "unmounted");
  await expect(root).toHaveAttribute("data-render-status", "idle");

  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await expectRendererReady(page);
  await expectCanvasPainted(page);

  const plot = await page.locator(".plot-area").first().boundingBox();
  expect(plot).not.toBeNull();
  await page.mouse.move(plot!.x + plot!.width * 0.5, plot!.y + plot!.height * 0.5);
  await expect(page.locator(".hover-row")).not.toHaveCount(0);
});

test("regenerates axis ticks and publishes the live domain while dragging", async ({
  page,
}) => {
  await page.goto("/");
  await expectRendererReady(page);
  await expect(page.locator(".external-domain-meter")).toHaveAttribute(
    "data-external-time-source",
    "data",
  );

  const initialTicks = await axisTickTexts(page, "main", "timeAxis");
  const initialPositions = await axisTickPositions(page, "main", "timeAxis");
  expect(initialTicks.length).toBeGreaterThan(0);
  const mainPlot = await page.locator('[data-demo-pane-id="main"] .plot-area').boundingBox();
  expect(mainPlot).not.toBeNull();

  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.5,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await page.mouse.down();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.92,
    mainPlot!.y + mainPlot!.height * 0.5,
    { steps: 6 },
  );

  await expect
    .poll(() => axisTickPositions(page, "main", "timeAxis"))
    .not.toEqual(initialPositions);
  await expect
    .poll(() => axisTickTexts(page, "main", "timeAxis"))
    .not.toEqual(initialTicks);
  await expect(page.locator(".external-domain-meter")).toHaveAttribute(
    "data-external-time-source",
    "fixed",
  );

  await page.mouse.up();
  await expectRendererReady(page);
});

test("keeps default wheel axis ticks live across short scroll pauses", async ({ page }) => {
  await page.goto("/");
  await expectRendererReady(page);

  const initialPositions = await axisTickPositions(page, "main", "timeAxis");
  const mainPlot = await page.locator('[data-demo-pane-id="main"] .plot-area').boundingBox();
  expect(mainPlot).not.toBeNull();

  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.5,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await page.mouse.wheel(0, -480);
  await page.waitForTimeout(150);
  await expect(axisTickPositions(page, "main", "timeAxis")).resolves.toEqual(
    initialPositions,
  );
  await expect(page.locator(".external-domain-meter")).toHaveAttribute(
    "data-external-time-domain",
    "data",
  );

  await page.locator("canvas").first().focus();
  await page.mouse.wheel(0, -480);
  const previewTicks = await changedAxisTicks(page, initialPositions);
  const meter = page.locator(".external-domain-meter");
  await expect(meter).toHaveAttribute("data-external-time-source", "fixed");
  const previewDomain = await meter.getAttribute("data-external-time-domain");

  await page.waitForTimeout(250);
  const pausedTicks = await axisTickSnapshot(page, "main", "timeAxis");
  expect(pausedTicks.map(tick => tick.position)).not.toEqual(initialPositions);
  await expect(meter).toHaveAttribute("data-external-time-domain", previewDomain!);
  // Native tick refinement can add or remove labels. Surviving labels must not snap back.
  const shared = pausedTicks.filter(tick => previewTicks.some(previous => previous.label === tick.label));
  expect(shared.length).toBeGreaterThan(1);
  for (const tick of shared) {
    expect(tick.position).toBe(previewTicks.find(previous => previous.label === tick.label)!.position);
  }

  await page.mouse.wheel(0, -480);
  await changedAxisTicks(page, pausedTicks.map(tick => tick.position));
});

async function expectRendererReady(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const root = document.querySelector(".chart-root");
          return {
            core: root?.getAttribute("data-core-status"),
            surface: root?.getAttribute("data-surface-status"),
            render: root?.getAttribute("data-render-status"),
            error: root?.getAttribute("data-status-error"),
          };
      }),
      { timeout: 15_000 },
    )
    .toEqual({
      core: "ready",
      surface: "ready",
      render: "rendered",
      error: null,
    });
}

async function axisTickTexts(
  page: Page,
  paneId: string,
  axisId: string,
): Promise<readonly string[]> {
  return page
    .locator(`.kvick-axis-ticks[data-pane-id="${paneId}"][data-axis-id="${axisId}"] .kvick-axis-tick-label`)
    .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
}

async function axisTickSnapshot(page: Page, paneId: string, axisId: string) {
  return page
    .locator(`.kvick-axis-ticks[data-pane-id="${paneId}"][data-axis-id="${axisId}"] .kvick-axis-tick`)
    .evaluateAll(nodes => nodes.filter(node => node.getClientRects().length > 0).map(node => {
      const rect = node.getBoundingClientRect();
      return { label: node.textContent ?? "", position: Math.round((rect.left + rect.width / 2) * 10) / 10 };
    }));
}

async function axisTickPositions(page: Page, paneId: string, axisId: string): Promise<readonly number[]> {
  return (await axisTickSnapshot(page, paneId, axisId)).map(tick => tick.position);
}

async function changedAxisTicks(page: Page, previous: readonly number[]) {
  let ticks = await axisTickSnapshot(page, "main", "timeAxis");
  await expect.poll(async () => {
    ticks = await axisTickSnapshot(page, "main", "timeAxis");
    return ticks.length > 0 && JSON.stringify(ticks.map(tick => tick.position)) !== JSON.stringify(previous);
  }).toBe(true);
  return ticks;
}

async function sampleCanvas(page: Page): Promise<CanvasSample> {
  return page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!(canvas instanceof HTMLCanvasElement)) {
      return {
        readable: false,
        reason: "missing-canvas",
      };
    }

    try {
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");
      if (!context) {
        return {
          readable: false,
          reason: "missing-2d-context",
          width: canvas.width,
          height: canvas.height,
        };
      }

      context.drawImage(canvas, 0, 0);
      const image = context.getImageData(0, 0, copy.width, copy.height).data;
      let nonWhite = 0;
      for (let index = 0; index < image.length; index += 4 * 97) {
        const red = image[index];
        const green = image[index + 1];
        const blue = image[index + 2];
        const alpha = image[index + 3];
        if (alpha !== 0 && (red < 248 || green < 248 || blue < 248)) {
          nonWhite += 1;
        }
      }

      return {
        readable: true,
        width: canvas.width,
        height: canvas.height,
        nonWhite,
      };
    } catch (error) {
      return {
        readable: false,
        reason: error instanceof Error ? error.message : String(error),
        width: canvas.width,
        height: canvas.height,
      };
    }
  });
}

async function expectCanvasPainted(page: Page) {
  await expect
    .poll(
      async () => {
        const sample = await sampleCanvas(page);
        return sample.readable ? sample.nonWhite : -1;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);

  const sample = await sampleCanvas(page);
  assertReadableCanvas(sample);
  expect(sample.nonWhite).toBeGreaterThan(0);
}

async function expectRenderedPointIndicator(page: Page) {
  const meter = page.locator(".rendered-points-meter");
  await expect(meter).toBeVisible();
  await expect
    .poll(
      async () => {
        const value = await meter.getAttribute("data-rendered-points");
        return value === null ? 0 : Number(value);
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  await expect(meter).toContainText("points");
}

async function expectCanvasRegionPainted(page: Page, selector: string) {
  await expect
    .poll(
      async () => {
        const sample = await sampleCanvasRegion(page, selector);
        return sample.readable ? sample.nonWhite : -1;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(5);

  const sample = await sampleCanvasRegion(page, selector);
  assertReadableCanvas(sample);
  expect(sample.nonWhite).toBeGreaterThan(5);
}

async function expectCanvasRegionColorPixels(
  page: Page,
  selector: string,
  filter: CanvasColorFilter,
) {
  await expect
    .poll(
      () => sampleCanvasRegionColorCount(page, selector, filter),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(50);
}

async function expectAxisLabelsClearTicks(page: Page, paneId: string) {
  const result = await page.evaluate((paneId) => {
      const labelRects = [
        ...document.querySelectorAll(`.kvick-axis-label[data-pane-id="${paneId}"][data-axis-label-text]`),
      ]
        .map((node) => {
          const rect = node.getBoundingClientRect();
          const glyphRect = (node.firstElementChild ?? node).getBoundingClientRect();
          return {
            axisId: node.getAttribute("data-axis-id"),
            centerY: rect.top + rect.height / 2,
            height: rect.height,
            left: glyphRect.left,
            right: glyphRect.right,
            side: node.getAttribute("data-axis-label-text"),
            top: rect.top,
            width: glyphRect.width,
          };
        })
        .filter((rect) => rect.width > 0 && rect.height > 0);
    const tickContainerRects = [...document.querySelectorAll(`.kvick-axis-ticks[data-pane-id="${paneId}"][data-side="left"], .kvick-axis-ticks[data-pane-id="${paneId}"][data-side="right"]`)]
      .map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          axisId: node.getAttribute("data-axis-id"),
          centerY: rect.top + rect.height / 2,
          left: rect.left,
          right: rect.right,
        };
      });
      const tickRects = [...document.querySelectorAll(`.kvick-axis-ticks[data-pane-id="${paneId}"][data-side="left"] .kvick-axis-tick-label, .kvick-axis-ticks[data-pane-id="${paneId}"][data-side="right"] .kvick-axis-tick-label`)]
        .map((node) => {
          const rect = node.getBoundingClientRect();
          return {
            axisId: node.closest(".kvick-axis-ticks")?.getAttribute("data-axis-id"),
            height: rect.height,
            left: rect.left,
            right: rect.right,
            top: rect.top,
            width: rect.width,
          };
        })
        .filter((rect) => rect.height > 0);

    return {
      labelLaneMismatches: labelRects.filter((labelRect) => {
        const tickContainerRect = tickContainerRects.find(
          (candidate) => candidate.axisId === labelRect.axisId,
        );
        const axisTickRects = tickRects.filter((tickRect) => tickRect.axisId === labelRect.axisId);
        const nearestTickEdge =
          labelRect.side === "left"
            ? Math.min(...axisTickRects.map((tickRect) => tickRect.left))
            : Math.max(...axisTickRects.map((tickRect) => tickRect.right));
        return (
          !tickContainerRect ||
          axisTickRects.some((tickRect) => tickRect.width <= 0) ||
          Math.abs(labelRect.centerY - tickContainerRect.centerY) > 4 ||
          (labelRect.side === "left" && labelRect.right > tickContainerRect.left + 0.5) ||
          (labelRect.side === "right" && labelRect.left < tickContainerRect.right - 0.5) ||
          Math.abs((labelRect.side === "left" ? labelRect.right : labelRect.left) - nearestTickEdge) > 1
        );
      }),
        overlaps: labelRects.flatMap((labelRect) =>
          tickRects
            .filter((tickRect) => tickRect.width > 0)
            .filter((tickRect) => rectsOverlap(labelRect, tickRect))
            .map((tickRect) => ({ labelRect, tickRect })),
        ),
    };

    function rectsOverlap(
      a: { readonly height: number; readonly left: number; readonly top: number; readonly width: number },
      b: { readonly height: number; readonly left: number; readonly top: number; readonly width: number },
    ) {
      return (
        a.left < b.left + b.width &&
        a.left + a.width > b.left &&
        a.top < b.top + b.height &&
        a.top + a.height > b.top
      );
    }
  }, paneId);

  expect(result.overlaps).toEqual([]);
  expect(result.labelLaneMismatches).toEqual([]);
}

async function dragPaneToDropIndex(page: Page, paneId: string, dropIndex: number) {
  const paneHandle = page
    .locator(`[data-demo-pane-id="${paneId}"]`)
    .getByRole("button", { name: /^Drag .+ pane$/ });
  await paneHandle.scrollIntoViewIfNeeded();
  const paneHandleBox = await paneHandle.boundingBox();
  expect(paneHandleBox).not.toBeNull();

  await page.mouse.move(
    paneHandleBox!.x + paneHandleBox!.width / 2,
    paneHandleBox!.y + paneHandleBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    paneHandleBox!.x + paneHandleBox!.width / 2,
    paneHandleBox!.y + paneHandleBox!.height / 2 - 16,
  );
  await expect(page.locator(`[data-pane-drag-preview="${paneId}"]`)).toBeVisible();

  const targetDropZone = page.locator(`.chart-root [data-pane-drop-index="${dropIndex}"]`);
  await targetDropZone.scrollIntoViewIfNeeded();
  await expect(targetDropZone.getByText("Drop pane here")).toBeVisible();
  const targetDropZoneBox = await targetDropZone.boundingBox();
  expect(targetDropZoneBox).not.toBeNull();
  await page.mouse.move(
    targetDropZoneBox!.x + targetDropZoneBox!.width / 2,
    targetDropZoneBox!.y + targetDropZoneBox!.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
}

async function sampleCanvasRegionColorCount(
  page: Page,
  selector: string,
  filter: CanvasColorFilter,
): Promise<number> {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) {
    return -1;
  }

  return page.evaluate(({ box, filter }) => {
    const canvas = document.querySelector("canvas");
    if (!(canvas instanceof HTMLCanvasElement)) {
      return -1;
    }
    const matchesChannelFilter = (value: number, min?: number, max?: number) =>
      (min === undefined || value >= min) && (max === undefined || value <= max);

    try {
      const canvasBox = canvas.getBoundingClientRect();
      const scaleX = canvas.width / canvasBox.width;
      const scaleY = canvas.height / canvasBox.height;
      const sx = Math.max(0, Math.floor((box.x - canvasBox.left) * scaleX));
      const sy = Math.max(0, Math.floor((box.y - canvasBox.top) * scaleY));
      const sw = Math.max(1, Math.min(canvas.width - sx, Math.ceil(box.width * scaleX)));
      const sh = Math.max(1, Math.min(canvas.height - sy, Math.ceil(box.height * scaleY)));
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");
      if (!context) {
        return -1;
      }

      context.drawImage(canvas, 0, 0);
      const image = context.getImageData(sx, sy, sw, sh).data;
      let count = 0;
      for (let index = 0; index < image.length; index += 4) {
        const red = image[index];
        const green = image[index + 1];
        const blue = image[index + 2];
        const alpha = image[index + 3];
        if (alpha === 0) {
          continue;
        }
        if (
          matchesChannelFilter(red, filter.redMin, filter.redMax) &&
          matchesChannelFilter(green, filter.greenMin, filter.greenMax) &&
          matchesChannelFilter(blue, filter.blueMin, filter.blueMax)
        ) {
          count += 1;
        }
      }
      return count;
    } catch {
      return -1;
    }
  }, { box, filter });
}

async function sampleCanvasRegion(page: Page, selector: string): Promise<CanvasSample> {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) {
    return {
      readable: false,
      reason: "missing-target",
    };
  }

  return page.evaluate(({ height, width, x, y }) => {
    const canvas = document.querySelector("canvas");
    if (!(canvas instanceof HTMLCanvasElement)) {
      return {
        readable: false,
        reason: "missing-canvas",
      };
    }

    try {
      const canvasBox = canvas.getBoundingClientRect();
      const scaleX = canvas.width / canvasBox.width;
      const scaleY = canvas.height / canvasBox.height;
      const sx = Math.max(0, Math.floor((x - canvasBox.left) * scaleX));
      const sy = Math.max(0, Math.floor((y - canvasBox.top) * scaleY));
      const sw = Math.max(1, Math.min(canvas.width - sx, Math.ceil(width * scaleX)));
      const sh = Math.max(1, Math.min(canvas.height - sy, Math.ceil(height * scaleY)));
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");
      if (!context) {
        return {
          readable: false,
          reason: "missing-2d-context",
          width: canvas.width,
          height: canvas.height,
        };
      }

      context.drawImage(canvas, 0, 0);
      const image = context.getImageData(sx, sy, sw, sh).data;
      let nonWhite = 0;
      for (let index = 0; index < image.length; index += 4 * 53) {
        const red = image[index];
        const green = image[index + 1];
        const blue = image[index + 2];
        const alpha = image[index + 3];
        if (alpha !== 0 && (red < 248 || green < 248 || blue < 248)) {
          nonWhite += 1;
        }
      }

      return {
        readable: true,
        width: sw,
        height: sh,
        nonWhite,
      };
    } catch (error) {
      return {
        readable: false,
        reason: error instanceof Error ? error.message : String(error),
        width: canvas.width,
        height: canvas.height,
      };
    }
  }, box);
}

function assertReadableCanvas(sample: CanvasSample): asserts sample is Extract<
  CanvasSample,
  { readonly readable: true }
> {
  if (!sample.readable) {
    throw new Error(`Canvas was not readable: ${sample.reason}`);
  }
}
