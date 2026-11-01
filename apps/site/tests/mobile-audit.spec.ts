import { writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

const kinds = [
  "line",
  "area",
  "bar",
  "scatter",
  "grouped",
  "stacked",
  "percent",
  "radar",
  "radial",
  "horizontal",
  "pie",
  "donut",
  "heatmap",
  "candlestick",
  "ohlc",
  "boxplot",
  "errorbar",
];

/** Same test-only mounted-instance access used by hover.spec.ts. */
async function chartSnapshot(root: Locator, pick = false) {
  return root.evaluate(async (element, pick) => {
    const key = Object.keys(element).find((key) => key.startsWith("__reactFiber$"))!;
    let fiber = (element as any)[key];
    while (fiber && !fiber.memoizedProps?.chart?.renderer) fiber = fiber.return;
    if (!fiber) throw new Error("Mounted chart instance not found");
    const chart = fiber.memoizedProps.chart;
    let result = pick ? await chart.renderer.navigatePick({ direction: "first" }) : undefined;
    for (
      let attempt = 0;
      attempt < 32 && result?.status === "ok" && result.value.active;
      attempt++
    ) {
      const plot = chart.resolvedStore.state.renderInput.plotRects.find(
        (plot: any) => plot.paneId === result.value.paneId,
      );
      if (
        result.value.canvasX > plot.x + 4 &&
        result.value.canvasX < plot.x + plot.width - 4 &&
        result.value.canvasY > plot.y + 4 &&
        result.value.canvasY < plot.y + plot.height - 4
      )
        break;
      const item = result.value.items[0];
      result = await chart.renderer.navigatePick({
        direction: "next-x",
        current: { seriesId: item.seriesId, index: item.index },
        step: 1,
      });
    }
    return {
      domains: Object.fromEntries(
        Object.entries(chart.resolvedStore.state.axisDomains).map(([id, value]) => [
          id,
          (value as any).domain,
        ]),
      ),
      selection: chart.atoms.selection.get(),
      xAxisId: chart.resolvedStore.state.renderInput.definition.axes.find(
        (axis: any) => axis.dimension === "x",
      ).id,
      point:
        result?.status === "ok" && result.value.active
          ? { x: result.value.canvasX, y: result.value.canvasY, mark: result.value.items[0].mark }
          : null,
    };
  }, pick);
}

async function trustedGesture(page: Page, points: { x: number; y: number }[][]) {
  const session = await page.context().newCDPSession(page);
  try {
    for (let i = 0; i < points.length; i++) {
      await session.send("Input.dispatchTouchEvent", {
        type: i === 0 ? "touchStart" : "touchMove",
        touchPoints: points[i].map((point, id) => ({ ...point, id })),
      });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

async function chartFor(page: Page, kind: string) {
  const pair = page.locator(`[data-comparison="${kind}"]`);
  await pair.scrollIntoViewIfNeeded();
  const root = pair.locator('[data-slot="kvick-chart"]');
  await root.waitFor({ state: "attached" });
  await root.scrollIntoViewIfNeeded();
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  return root;
}

async function runtime(page: Page, kind: string) {
  await page.goto(`/docs/components/${kind}`);
  const example = page.locator(`[data-chart-example="${kind}"]`).frameLocator("iframe");
  const root = example.locator('[data-slot="kvick-chart"]');
  await root.scrollIntoViewIfNeeded();
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  return { example, root };
}

// Chromium sends real touch input, rather than resizing desktop mouse tests.
test("every chart family renders, accepts tap inspection, and keeps its reading inside the mobile frame", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/compare");
  const rows: Record<string, unknown>[] = [];
  for (const kind of kinds) {
    try {
      const root = await chartFor(page, kind);
      const state = await chartSnapshot(root, true);
      expect(state.point, `${kind}: native inspection coordinate`).not.toBeNull();
      const canvas = (await root.locator("canvas").boundingBox())!;
      await page.touchscreen.tap(canvas.x + state.point!.x, canvas.y + state.point!.y);
      const tooltip = root.getByRole("group", { name: "Pinned chart reading" });
      await expect(tooltip, `${kind}: trusted tap pins inspection`).toBeVisible({ timeout: 3000 });
      const layout = await root.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const tooltip = element.querySelector<HTMLElement>('[data-slot="kvick-chart-tooltip"]')!;
        const reading = tooltip.getBoundingClientRect();
        const clippedTicks = Array.from(element.querySelectorAll(".kvick-axis-tick-label"))
          .filter((label) => {
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            return text.left < bounds.left - 1 || text.right > bounds.right + 1;
          })
          .map((label) => label.textContent);
        const undersizedControls = Array.from(element.querySelectorAll("button"))
          .filter((button) => {
            const rect = button.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
          })
          .map((button) => ({
            label: button.getAttribute("aria-label") ?? button.textContent,
            width: button.getBoundingClientRect().width,
            height: button.getBoundingClientRect().height,
          }));
        return {
          width: bounds.width,
          tooltipOverflow: tooltip.scrollWidth > tooltip.clientWidth,
          withinFrame:
            reading.left >= bounds.left - 1 &&
            reading.right <= bounds.right + 1 &&
            reading.top >= bounds.top - 1 &&
            reading.bottom <= bounds.bottom + 1,
          clippedTicks,
          undersizedControls,
        };
      });
      rows.push({ kind, ...layout });
      expect.soft(layout.withinFrame, `${kind}: reading fits root`).toBe(true);
      expect.soft(layout.tooltipOverflow, `${kind}: reading content fits`).toBe(false);
      expect.soft(layout.clippedTicks, `${kind}: labels fit root`).toEqual([]);
      await root.screenshot({ path: info.outputPath(`${kind}-tap.png`) });
      await tooltip.getByRole("button", { name: "Unpin chart reading" }).tap();
      await expect(tooltip).toHaveCount(0);
      if (!["pie", "donut", "radar", "radial"].includes(kind)) {
        const before = await chartSnapshot(root);
        const plot = (await root.locator("[data-example-plot]").boundingBox())!;
        const center = { x: plot.x + plot.width / 2, y: plot.y + plot.height / 2 };
        const distance = Math.min(20, plot.width / 8);
        await trustedGesture(page, [
          [
            { x: center.x - distance, y: center.y },
            { x: center.x + distance, y: center.y },
          ],
          [
            { x: center.x - distance * 1.5 + 8, y: center.y },
            { x: center.x + distance * 1.5 + 8, y: center.y },
          ],
        ]);
        const firstAxis = before.xAxisId;
        const span = (domain: any) => domain[1] - domain[0];
        await expect
          .poll(async () => span((await chartSnapshot(root)).domains[firstAxis]), { timeout: 3000 })
          .toBeCloseTo(span(before.domains[firstAxis]) / 1.5, 1);
      }
    } catch (error) {
      rows.push({ kind, error: String(error) });
      expect.soft(false, `${kind}: ${String(error)}`).toBe(true);
    }
  }
  const report = info.outputPath("chart-family-audit.json");
  await writeFile(report, JSON.stringify({ rows, errors }, null, 2));
  await info.attach("chart-family-audit.json", { path: report, contentType: "application/json" });
  expect(errors).toEqual([]);
});

test("dense signals can be searched, isolated, restored, and paged using touch", async ({
  page,
}, info) => {
  const { example, root } = await runtime(page, "signals");
  await example.getByRole("button", { name: "Series", exact: true }).tap();
  const dialog = example.getByRole("dialog", { name: "Chart series" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("searchbox").fill("signal-004");
  const isolate = dialog.getByRole("button", { name: /^Isolate / }).first();
  await isolate.tap();
  await expect(dialog.getByRole("button", { name: "Restore visibility" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Restore visibility" }).tap();
  await dialog.getByRole("button", { name: "Close series" }).tap();
  const state = await chartSnapshot(root, true);
  const canvas = (await root.locator("canvas").boundingBox())!;
  await page.touchscreen.tap(canvas.x + state.point!.x, canvas.y + state.point!.y);
  const tooltip = example.getByRole("group", { name: "Pinned chart reading" });
  await expect(tooltip).toBeVisible();
  await tooltip.getByRole("button", { name: "Next readings" }).tap();
  await expect(tooltip.locator('[data-slot="kvick-chart-reading-pages"]')).toContainText("13–24");
  await root.screenshot({ path: info.outputPath("dense-signals-touch.png") });
});

test("remote stream retry and loading recover through touch", async ({ page }) => {
  let requests = 0;
  await page.route("**/examples/signal.columns", async (route) => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: "Temporarily unavailable" });
    else await route.continue();
  });
  await page.goto("/docs/components/remote");
  const example = page.locator('[data-chart-example="remote"]').frameLocator("iframe");
  await example.getByRole("button", { name: "Retry loading" }).tap();
  const root = example.locator('[data-slot="kvick-chart"]');
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  expect(requests).toBe(2);
});

test("audit gap: the standard frame exposes its data view to touch without a keyboard", async ({
  page,
}) => {
  test.fail(true, "The frame only opens its data view from Shift+Enter; it has no touch control.");
  const { root } = await runtime(page, "line");
  await expect(root.getByRole("button", { name: /view data|show data|data table/i })).toBeVisible({
    timeout: 1000,
  });
});

test("audit gap: tapping a datum can perform the advertised clickSelect action", async ({
  page,
}) => {
  test.fail(true, "Touch taps currently pin inspection and bypass clickSelect.");
  await page.goto("/compare");
  const root = await chartFor(page, "line");
  const before = await chartSnapshot(root, true);
  const canvas = (await root.locator("canvas").boundingBox())!;
  await page.touchscreen.tap(canvas.x + before.point!.x, canvas.y + before.point!.y);
  await expect
    .poll(async () => (await chartSnapshot(root)).selection, { timeout: 1000 })
    .not.toEqual(before.selection);
});

test("table and help touch controls work after their keyboard-only entry point", async ({
  page,
}, info) => {
  const { example, root } = await runtime(page, "basic");
  await root.locator("canvas").focus();
  await page.keyboard.press("Shift+Enter");
  const table = example.locator('[data-slot="kvick-chart-data-table"]');
  await expect(table.getByRole("table")).toBeVisible();
  await table.getByRole("button", { name: "Next", exact: true }).tap();
  await expect(table).toContainText("Page 2");
  await table.getByRole("button", { name: "Previous", exact: true }).tap();
  await expect(table).toContainText("Page 1");
  await root.screenshot({ path: info.outputPath("table-touch.png") });
  await table.getByRole("button", { name: "Close", exact: true }).tap();
  await page.keyboard.press("?");
  const help = example.getByRole("dialog", { name: "Chart keyboard help" });
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close help" }).tap();
  await expect(help).toHaveCount(0);
});

test("audit records caption clearance and how much of a small plot inspection covers", async ({
  page,
}, info) => {
  await page.goto("/compare");
  const rows = [];
  for (const kind of ["area", "percent", "radar", "boxplot"]) {
    const root = await chartFor(page, kind);
    const state = await chartSnapshot(root, true);
    const canvas = (await root.locator("canvas").boundingBox())!;
    await page.touchscreen.tap(canvas.x + state.point!.x, canvas.y + state.point!.y);
    const tooltip = root.getByRole("group", { name: "Pinned chart reading" });
    await expect(tooltip).toBeVisible();
    rows.push(
      await root.evaluate((element, kind) => {
        const header = element.querySelector("header")!.getBoundingClientRect();
        const plot = element.querySelector("[data-example-plot]")!.getBoundingClientRect();
        const reading = element
          .querySelector('[data-slot="kvick-chart-tooltip"]')!
          .getBoundingClientRect();
        const overlap =
          Math.max(0, Math.min(plot.right, reading.right) - Math.max(plot.left, reading.left)) *
          Math.max(0, Math.min(plot.bottom, reading.bottom) - Math.max(plot.top, reading.top));
        return {
          kind,
          headerClearance: plot.top - header.bottom,
          inspectionPlotCoverage: overlap / (plot.width * plot.height),
        };
      }, kind),
    );
    await tooltip.getByRole("button", { name: "Unpin chart reading" }).tap();
  }
  const report = info.outputPath("compact-layout.json");
  await writeFile(report, JSON.stringify(rows, null, 2));
  await info.attach("compact-layout.json", { path: report, contentType: "application/json" });
});
