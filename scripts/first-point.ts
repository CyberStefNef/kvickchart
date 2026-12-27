import type { JSHandle, Locator } from "@playwright/test";

/** The mounted chart of a `kvick-chart` element. There is no public way from the page to it. */
export async function mountedChart(chart: Locator): Promise<JSHandle<any>> {
  return chart.evaluateHandle((element) => {
    const key = Object.keys(element).find((key) => key.startsWith("__reactFiber$"))!;
    let fiber = (element as any)[key];
    while (fiber && !fiber.memoizedProps?.chart?.renderer) fiber = fiber.return;
    if (!fiber) throw new Error("Mounted chart instance not found");
    return fiber.memoizedProps.chart;
  });
}

/** Where the chart draws its first data point that is not at the edge of the plot, so that a tap can land on it. */
export async function firstPoint(chart: Locator): Promise<{ x: number; y: number }> {
  return (await mountedChart(chart)).evaluate(async ({ renderer, resolvedStore }) => {
    let result = await renderer.navigatePick({ direction: "first" });
    for (let attempt = 0; attempt < 32 && result.status === "ok" && result.value.active; attempt++) {
      const { canvasX: x, canvasY: y, paneId, items: [item] } = result.value;
      const plot = resolvedStore.state.renderInput.plotRects.find((rect: any) => rect.paneId === paneId);
      const inside = x > plot.x + 4 && x < plot.x + plot.width - 4 && y > plot.y + 4 && y < plot.y + plot.height - 4;
      if (inside) return { x, y };
      result = await renderer.navigatePick({
        direction: "next-x", current: { seriesId: item.seriesId, index: item.index }, step: 1,
      });
    }
    throw new Error("No data point inside the plot");
  });
}
