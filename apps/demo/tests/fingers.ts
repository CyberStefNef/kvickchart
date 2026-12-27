import { expect, type Locator, type Page } from "@playwright/test";
import { mountedChart } from "../../../scripts/first-point";

export type Point = { readonly x: number; readonly y: number };

/**
 * Real touch input of Chromium, which also scrolls the page when nothing stops it. Each entry has
 * the places of all fingers. `hold` waits before the first movement, `during` runs before they lift.
 */
export async function trustedGesture(
  page: Page, steps: readonly (readonly Point[])[],
  { hold = 0, during }: { hold?: number; during?: () => Promise<void> } = {},
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  try {
    let previous = 0;
    for (const [index, points] of steps.entries()) {
      await session.send("Input.dispatchTouchEvent", {
        type: points.length > previous ? "touchStart" : "touchMove",
        touchPoints: points.map((point, id) => ({ ...point, id })),
      });
      previous = points.length;
      if (index === 0 && hold) await page.waitForTimeout(hold);
    }
    await during?.();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

/** One finger that goes from one place to another. */
export const swipe = (from: Point, to: Point, steps = 8): Point[][] =>
  Array.from({ length: steps + 1 }, (_, step) => [{
    x: from.x + ((to.x - from.x) * step) / steps,
    y: from.y + ((to.y - from.y) * step) / steps,
  }]);

/** Two fingers beside each other that move apart around a place. */
export const pinch = ({ x, y }: Point, from = 25, to = 75, steps = 8): Point[][] =>
  Array.from({ length: steps + 1 }, (_, step) => {
    const distance = from + ((to - from) * step) / steps;
    return [{ x: x - distance, y }, { x: x + distance, y }];
  });

type View = {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly intervals: readonly { readonly axisId: string; readonly domain: readonly [number, number] }[];
  readonly series: readonly string[];
};

/** A chart of `/touch` and places on its plot, from 0 to 1. */
export async function openTouch(page: Page, name = "First", search = "") {
  await page.goto(`/touch${search}`);
  return chartNamed(page, name);
}

export async function chartNamed(page: Page, name: string) {
  const root = page.locator('[data-slot="kvick-chart"]').filter({ has: page.getByLabel(name, { exact: true }) });
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  const at = async (x: number, y: number): Promise<Point> => {
    const box = (await root.locator('[data-slot="kvick-chart-frame-plot"]').boundingBox())!;
    return { x: box.x + box.width * x, y: box.y + box.height * y };
  };
  return { root, at, view: async () => (await mountedChart(root)).evaluate((chart): View => {
    const { axisDomains } = chart.resolvedStore.state;
    const { series, intervals } = chart.store.state.selection;
    return { x: axisDomains.x.domain, y: axisDomains.y.domain, intervals, series };
  }) };
}

export async function useTool(root: Locator, tool: "pan" | "zoom" | "select", mode?: "x" | "y" | "xy") {
  await root.getByRole("button", { name: tool, exact: true }).tap();
  if (mode) await root.getByRole("button", { name: mode, exact: true }).tap();
}

export const pinned = (root: Locator) => root.getByRole("group", { name: "Pinned chart reading" });
export const preview = (root: Locator) => root.locator('[data-slot="kvick-chart-interaction-overlay"]');
export const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
export const tapAt = (page: Page, { x, y }: Point) => page.touchscreen.tap(x, y);

/** Taps twice until the view is back. A busy computer can be too slow for a double tap. */
export async function resetByDoubleTap(
  page: Page, point: Point, domain: () => Promise<readonly [number, number]>, wanted: readonly [number, number],
): Promise<void> {
  const close = page.getByRole("button", { name: "Unpin chart reading" });
  await expect(async () => {
    // Two slow taps open a reading, which can cover the place.
    if (await close.count()) await close.first().tap();
    await tapAt(page, point);
    await tapAt(page, { x: point.x + 4, y: point.y + 3 });
    await expect.poll(domain, { timeout: 2000 }).toEqual(wanted);
  }).toPass({ timeout: 20_000 });
}
