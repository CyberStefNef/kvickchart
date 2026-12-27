import { expect, test } from "@playwright/test";
import { collectErrors, span } from "./charts";
import {
  chartNamed, openTouch as open, pinch, pinned, preview, reading, resetByDoubleTap, scrolled, swipe, tapAt, trustedGesture, useTool,
  type Point,
} from "./fingers";

let errors: string[];
test.beforeEach(({ page }) => { errors = collectErrors(page); });
test.afterEach(() => expect(errors).toEqual([]));

for (const mode of ["x", "y", "xy"] as const) {
  test(`one finger draws a ${mode} box with the zoom and the selection tool`, async ({ page }) => {
    const { root, at, view } = await open(page);
    const before = await view();
    const [from, to] = [await at(0.25, 0.25), await at(0.75, 0.7)];
    await useTool(root, "zoom", mode);
    await trustedGesture(page, swipe(from, to), {
      during: async () => {
        await expect(preview(root)).toHaveAttribute("data-mode", mode);
        const box = (await preview(root).boundingBox())!;
        if (mode !== "y") expect(box.width).toBeCloseTo(to.x - from.x, 0);
        if (mode !== "x") expect(box.height).toBeCloseTo(to.y - from.y, 0);
      },
    });
    await expect(preview(root)).toHaveCount(0);
    await expect.poll(async () => span((await view()).x) / span(before.x)).toBeCloseTo(mode === "y" ? 1 : 0.5, 1);
    await expect.poll(async () => span((await view()).y) / span(before.y)).toBeCloseTo(mode === "x" ? 1 : 0.45, 1);
    expect(await scrolled(page)).toBe(0);

    const zoomed = await view();
    await useTool(root, "select");
    await trustedGesture(page, swipe(to, from));
    await expect.poll(async () => (await view()).intervals.map(({ axisId }) => axisId).sort())
      .toEqual(mode === "xy" ? ["x", "y"] : [mode]);
    const after = await view();
    expect([after.x, after.y]).toEqual([zoomed.x, zoomed.y]);
  });
}

test("two taps set the start and the end of a selection, and no reading opens", async ({ page }) => {
  const { root, at, view } = await open(page);
  await useTool(root, "select");
  await tapAt(page, await at(0.25, 0.5));
  await expect(preview(root)).toHaveAttribute("data-anchored", "true");
  await tapAt(page, await at(0.75, 0.5));
  await expect.poll(async () => (await view()).intervals.length).toBe(1);
  expect(span((await view()).intervals[0]!.domain) / span((await view()).x)).toBeCloseTo(0.5, 1);
  await expect(reading(root)).toHaveCount(0);
  await expect(preview(root)).toHaveCount(0);
});

test("a start point goes away with a tap elsewhere, another tool, two fingers, and a turned phone", async ({ page }) => {
  const { root, at } = await open(page);
  await useTool(root, "select");
  const set = async () => {
    await tapAt(page, await at(0.25, 0.5));
    await expect(preview(root)).toHaveCount(1);
    await page.waitForTimeout(350);
  };
  await set();
  await page.getByRole("heading").tap();
  await expect(preview(root)).toHaveCount(0);
  await set();
  await useTool(root, "zoom");
  await expect(preview(root)).toHaveCount(0);
  await set();
  await trustedGesture(page, pinch(await at(0.5, 0.5)));
  await expect(preview(root)).toHaveCount(0);
  await set();
  await page.setViewportSize({ width: 740, height: 390 });
  await expect(preview(root)).toHaveCount(0);
});

test("two fingers zoom and move in every tool, also when the first one has begun something", async ({ page }) => {
  const { root, at, view } = await open(page);
  for (const tool of ["pan", "zoom", "select"] as const) {
    await useTool(root, tool);
    const before = await view();
    const [left, right] = [await at(0.4, 0.5), await at(0.6, 0.5)];
    // The second finger lands after the first one has moved a little.
    await trustedGesture(page, [
      [left], [{ x: left.x + 12, y: left.y }],
      ...pinch({ x: (left.x + right.x) / 2, y: left.y }, 30, 60),
    ]);
    // Exactly, because the last movement can still be on its way.
    await expect.poll(async () => span((await view()).x) / span(before.x), tool).toBeCloseTo(0.5, 5);
    const zoomed = await view();
    expect(zoomed.y).toEqual(before.y);
    expect(zoomed.intervals).toEqual([]);
    await expect(preview(root)).toHaveCount(0);
    // The same distance all the time, further to the left.
    await trustedGesture(page, Array.from({ length: 9 }, (_, step) =>
      [{ x: left.x - step * 5, y: left.y }, { x: right.x - step * 5, y: right.y }]));
    await expect.poll(async () => (await view()).x[0], tool).toBeGreaterThan(zoomed.x[0]);
    expect(span((await view()).x)).toBeCloseTo(span(zoomed.x), 3);
    await root.getByRole("button", { name: "pan", exact: true }).tap();
    await resetByDoubleTap(page, await at(0.5, 0.5), async () => (await view()).x, [0, 399]);
  }
});

test("a double tap resets the view in every tool and leaves nothing open", async ({ page }) => {
  const { root, at, view } = await open(page);
  const start = await view();
  for (const tool of ["pan", "zoom", "select"] as const) {
    await useTool(root, "pan");
    await trustedGesture(page, pinch(await at(0.5, 0.5)));
    await expect.poll(async () => span((await view()).x)).toBeLessThan(250);
    await useTool(root, tool);
    await resetByDoubleTap(page, await at(0.5, 0.5), async () => (await view()).x, start.x);
    await expect(reading(root)).toHaveCount(0);
    await expect(preview(root)).toHaveCount(0);
  }
  const lane = root.locator('.kvick-axis-ticks[data-axis-id="y"]');
  const box = (await lane.boundingBox())!;
  const place = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await trustedGesture(page, swipe(place, { x: place.x, y: place.y - 60 }));
  await expect.poll(async () => (await view()).y).not.toEqual(start.y);
  await resetByDoubleTap(page, place, async () => (await view()).y, start.y);
});

test("a reading keeps clear of the finger, lets taps through, and goes away with a tap elsewhere", async ({ page }) => {
  const { root, at } = await open(page);
  const title = reading(root).locator(".kvick-readings-title");
  for (const share of [0.2, 0.85]) {
    const point = await at(share, 0.15);
    await tapAt(page, point);
    await expect.poll(async () => Number((await title.innerText()).replace(/\D/g, ""))).toBeCloseTo(399 * share, -1);
    const box = (await reading(root).boundingBox())!;
    expect(point.x > box.x && point.x < box.x + box.width, `reading at ${share}`).toBe(false);
    await expect(reading(root).getByRole("button")).toHaveCount(0);
    await expect(pinned(root)).toHaveCount(0);
  }
  // The second reading lies on the left, where this tap goes.
  const box = (await reading(root).boundingBox())!;
  const before = await title.innerText();
  await page.waitForTimeout(350);
  await tapAt(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await expect(title).not.toHaveText(before);
  await page.getByRole("heading").tap();
  await expect(root.locator('[data-slot="kvick-chart-tooltip"]')).toHaveCount(0);
});

test("with pinning, a tap pins the reading, and closing it also ends the highlight of its rows", async ({ page }) => {
  const { root, at } = await open(page, "First", "?pinning=1");
  const dimmed = root.locator(".kvick-legend [data-dimmed]");
  for (const close of [
    () => pinned(root).getByRole("button", { name: "Unpin chart reading" }).tap(),
    () => page.getByRole("heading").tap(),
  ]) {
    await tapAt(page, await at(0.2, 0.15));
    await pinned(root).getByRole("button", { name: /^Cellar/ }).tap();
    await expect(dimmed).toHaveCount(4);
    const size = (await pinned(root).getByRole("button", { name: "Unpin chart reading" }).boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
    await close();
    await expect(root.locator('[data-slot="kvick-chart-tooltip"]')).toHaveCount(0);
    await expect(dimmed).toHaveCount(0);
  }
});

test("on a wide chart the reading is above or beside the finger", async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 390 });
  const { root, at } = await open(page, "Second");
  await root.scrollIntoViewIfNeeded();
  const point = await at(0.4, 0.9);
  await tapAt(page, point);
  await expect(reading(root)).toBeVisible();
  const box = (await reading(root).boundingBox())!;
  const clear = [point.y - (box.y + box.height), box.x - point.x, point.x - (box.x + box.width)];
  expect(Math.max(...clear)).toBeGreaterThanOrEqual(20);
});

test("after a long press the reading follows the finger, and the chart and the page stay", async ({ page }) => {
  const { root, at, view } = await open(page);
  const before = await view();
  const title = reading(root).locator(".kvick-readings-title");
  let first = "";
  const from = await at(0.2, 0.7);
  await trustedGesture(page, [[from]], {
    hold: 500,
    during: async () => { await expect(title).toBeVisible(); first = await title.innerText(); },
  });
  await trustedGesture(page, swipe(from, await at(0.8, 0.2)), {
    hold: 500,
    during: async () => {
      await expect.poll(() => title.innerText()).not.toBe(first);
      expect(Number((await title.innerText()).replace(/\D/g, ""))).toBeCloseTo(399 * 0.8, -1);
    },
  });
  await expect(title).toBeVisible();
  expect(await view()).toEqual(before);
  expect(await scrolled(page)).toBe(0);
});

test("the page scrolls past a chart and its time axis, but not while a box needs that direction", async ({ page }) => {
  const { root, at, view } = await open(page);
  const before = await view();
  const lane = (await root.locator('.kvick-axis-ticks[data-axis-id="x"]').boundingBox())!;
  const upwards = async (from: Point) => {
    await page.evaluate(() => scrollTo(0, 0));
    await trustedGesture(page, swipe(from, { x: from.x + 10, y: from.y - 160 }));
    return scrolled(page);
  };
  expect(await upwards(await at(0.5, 0.9)), "chart").toBeGreaterThan(100);
  expect(await upwards({ x: lane.x + lane.width / 2, y: lane.y + lane.height / 2 }), "time axis").toBeGreaterThan(100);
  await page.evaluate(() => scrollTo(0, 0));
  await useTool(root, "select", "x");
  expect(await upwards(await at(0.5, 0.9)), "selection along x").toBeGreaterThan(100);
  await page.evaluate(() => scrollTo(0, 0));
  expect(await view()).toEqual(before);
  await useTool(root, "select", "xy");
  expect(await upwards(await at(0.5, 0.9)), "selection of both").toBe(0);
});

test("touchInteractions decides who gets a swipe", async ({ page }) => {
  let chart = await open(page, "First", "?touch=none");
  const before = await chart.view();
  const lane = (await chart.root.locator('.kvick-axis-ticks[data-axis-id="y"]').boundingBox())!;
  const axis = { x: lane.x + lane.width / 2, y: lane.y + lane.height * 0.9 };
  await trustedGesture(page, swipe(axis, { x: axis.x, y: axis.y - 150 }));
  expect(await scrolled(page)).toBeGreaterThan(100);
  await page.evaluate(() => scrollTo(0, 0));
  await trustedGesture(page, swipe(await chart.at(0.8, 0.5), await chart.at(0.3, 0.5)));
  expect(await chart.view()).toEqual(before);
  await tapAt(page, await chart.at(0.5, 0.5));
  await expect(reading(chart.root)).toBeVisible();

  chart = await open(page, "First", "?touch=all");
  await trustedGesture(page, swipe(await chart.at(0.5, 0.9), await chart.at(0.45, 0.2)));
  expect(await scrolled(page)).toBe(0);
});

test("linked charts follow each other under a finger", async ({ page }) => {
  const { root, at, view } = await open(page);
  const second = await chartNamed(page, "Second");
  const same = () => expect(async () => expect((await second.view()).x).toEqual((await view()).x)).toPass({ timeout: 10_000 });
  await trustedGesture(page, pinch(await at(0.5, 0.5)));
  await expect.poll(async () => span((await view()).x)).toBeCloseTo(133, 3);
  await same();
  await useTool(root, "zoom", "x");
  await trustedGesture(page, swipe(await at(0.25, 0.5), await at(0.75, 0.5)));
  await expect.poll(async () => span((await view()).x)).toBeCloseTo(66.5, 0);
  await same();
  await second.root.scrollIntoViewIfNeeded();
  await resetByDoubleTap(page, await second.at(0.5, 0.5), async () => (await view()).x, [0, 399]);
});

test("names in the legend react to a finger a little beside them, and nothing overflows", async ({ page }) => {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    const { root } = await open(page);
    const names = root.locator(".kvick-legend button");
    const boxes = await names.evaluateAll((all) => all.map((name) => {
      const { left, right, top, bottom } = name.getBoundingClientRect();
      const reached = [[left - 6, top - 1], [right + 6, bottom + 1]].map(([x, y]) => document.elementFromPoint(x!, y!));
      return { inside: left >= 0 && right <= innerWidth, reached: reached.every((element) => element === name) };
    }));
    expect(boxes).toEqual(boxes.map(() => ({ inside: true, reached: true })));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
