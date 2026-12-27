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

/** Same test-only mounted-instance access used by marks-hover.spec.ts. */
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
  const section = page.locator(`[data-mark="${kind}"]`);
  await section.scrollIntoViewIfNeeded();
  const root = section.locator('[data-slot="kvick-chart"]');
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  return root;
}

// Chromium sends real touch input, rather than resizing desktop mouse tests.
test("every chart family renders, accepts tap inspection, and keeps its reading inside the mobile frame", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/marks");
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
        return {
          tooltipOverflow: tooltip.scrollWidth > tooltip.clientWidth,
          withinFrame:
            reading.left >= bounds.left - 1 &&
            reading.right <= bounds.right + 1 &&
            reading.top >= bounds.top - 1 &&
            reading.bottom <= bounds.bottom + 1,
          clippedTicks,
        };
      });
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
      expect.soft(false, `${kind}: ${String(error)}`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});
