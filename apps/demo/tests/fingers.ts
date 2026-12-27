import type { Page } from "@playwright/test";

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
