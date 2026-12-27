import { expect, test, type Locator, type Page } from "@playwright/test";
import { firstPoint, mountedChart } from "../../../scripts/first-point";
import { collectErrors, markFor } from "./charts";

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
  "interval",
  "heatmap",
  "candlestick",
  "ohlc",
  "boxplot",
  "errorbar",
];

async function xDomain(chart: Locator): Promise<readonly [number, number]> {
  return (await mountedChart(chart)).evaluate(({ resolvedStore: { state } }) => {
    const axis = state.renderInput.definition.axes.find((axis: any) => axis.dimension === "x");
    return state.axisDomains[axis.id].domain;
  });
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

// Chromium sends real touch input, rather than resizing desktop mouse tests.
test("every chart family renders, accepts tap inspection, and keeps its reading inside the mobile frame", async ({
  page,
}, info) => {
  const errors = collectErrors(page);
  await page.goto("/marks");
  for (const kind of kinds) {
    try {
      const { chart: root } = await markFor(page, kind);
      const point = await firstPoint(root);
      const canvas = (await root.locator("canvas").boundingBox())!;
      await page.touchscreen.tap(canvas.x + point.x, canvas.y + point.y);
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
        const span = ([start, end]: readonly [number, number]) => end - start;
        const before = span(await xDomain(root));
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
        await expect
          .poll(async () => span(await xDomain(root)), { timeout: 3000 })
          .toBeCloseTo(before / 1.5, 1);
      }
    } catch (error) {
      expect.soft(false, `${kind}: ${String(error)}`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});
