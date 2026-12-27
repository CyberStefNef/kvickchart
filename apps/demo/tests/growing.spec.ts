import { expect, test } from "@playwright/test";

import { collectErrors, span, xDomain } from "./charts";
import { colored, difference, pictureOf } from "./pictures";

// Both charts fit in the window, and there is room for the mouse beside them.
test.use({ viewport: { width: 1200, height: 900 } });

const kinds = [
  { kind: "lines", rows: 2_400_000 },
  { kind: "points", rows: 1_500_000 },
  { kind: "loop", rows: 1_300_000 },
  { kind: "bars", rows: 600_000 },
];

for (const { kind, rows } of kinds) {
  test(`a chart of ${kind} that got its rows in pieces looks like one that got all at once`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectErrors(page);
    await page.goto(`/growing?kind=${kind}`);
    const charts = ["In pieces", "At once"].map((name) =>
      page.locator('[data-slot="kvick-chart"]').filter({ has: page.getByLabel(name) }),
    );
    for (const chart of charts) {
      await expect(chart).toHaveAttribute("data-render-status", "rendered", { timeout: 30_000 });
    }
    await expect(page.locator("[data-rows]").first()).toHaveAttribute("data-rows", String(rows), { timeout: 30_000 });

    const look = async (view: string) => {
      await page.mouse.move(1150, 450);
      // A view that moved gets all of its detail once it rests.
      await expect(async () => {
        const [pieces, atOnce] = [await pictureOf(charts[0]!), await pictureOf(charts[1]!)];
        expect(await colored(pieces), view).toBeGreaterThan(0.05);
        expect(await difference(pieces, atOnce), view).toBeLessThan(0.001);
      }).toPass({ timeout: 20_000, intervals: [250, 500, 1000] });
    };
    type Domain = readonly [number, number];
    /** Does the same on each chart, and waits until its view has moved. */
    const onEach = async (act: (x: number, y: number) => Promise<void>, hasMoved: (before: Domain, after: Domain) => boolean) => {
      for (const chart of charts) {
        const box = (await chart.boundingBox())!;
        const before = await xDomain(chart);
        await act(box.x + 500, box.y + 200);
        await expect.poll(async () => hasMoved(before, await xDomain(chart))).toBe(true);
      }
    };
    await look("all rows");
    await onEach(async (x, y) => {
      await page.mouse.move(x, y);
      for (let step = 0; step < 5; step += 1) await page.mouse.wheel(0, -200);
    }, (before, after) => span(after) < span(before) / 2);
    await look("closer");
    await onEach(async (x, y) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= 6; step += 1) await page.mouse.move(x + step * 20, y);
      await page.mouse.up();
    }, ([before], [after]) => after < before);
    await look("beside");
    expect(errors).toEqual([]);
  });
}

test("charts on one page grow together, and new ones can take their place", async ({ page }) => {
  test.setTimeout(180_000);
  const problems = collectErrors(page);
  page.on("console", (message) => {
    if (/WebGL|context/i.test(message.text())) problems.push(message.text());
  });
  await page.goto("/growing?together=true");
  const charts = kinds.map(({ kind }) =>
    page.locator('[data-slot="kvick-chart"]').filter({ has: page.getByLabel(kind, { exact: true }) }),
  );
  // A browser keeps about 16 WebGL contexts, so five rounds only work if old charts give theirs back.
  for (let round = 0; round < 5; round += 1) {
    if (round) await page.getByRole("button", { name: "New charts" }).click();
    // The first chart is zoomed while all of them get their rows.
    await expect(charts[0]!).toHaveAttribute("data-render-status", "rendered", { timeout: 30_000 });
    await page.mouse.move(300, 200);
    for (let step = 0; step < 6; step += 1) {
      await page.mouse.wheel(0, step < 3 ? -200 : 200);
      await page.waitForTimeout(50);
    }
    for (const [index, chart] of charts.entries()) {
      await expect(page.locator("[data-rows]").nth(index)).toHaveAttribute("data-rows", String(kinds[index]!.rows), { timeout: 60_000 });
      await expect(chart).toHaveAttribute("data-render-status", "rendered");
      await expect(async () => {
        expect(await colored(await pictureOf(chart)), kinds[index]!.kind).toBeGreaterThan(0.05);
      }).toPass({ timeout: 20_000 });
    }
  }
  expect(problems).toEqual([]);
});

test("a chart that somebody used leaves the memory of the page after it is closed", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/growing?kind=bars");
  const rows = page.locator("[data-rows]").first();
  await expect(rows).toHaveAttribute("data-rows", "600000", { timeout: 30_000 });
  const box = (await page.getByLabel("In pieces").boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.wheel(0, -200);
  await page.mouse.down();
  await page.mouse.move(box.x + 360, box.y + 200, { steps: 4 });
  await page.mouse.up();

  const charts = await page.evaluateHandle(() =>
    [...document.querySelectorAll('[data-slot="kvick-chart"] canvas[tabindex]')].map((canvas) => {
      type Fiber = { return?: Fiber; memoizedProps?: { chart?: object } };
      const key = Object.keys(canvas).find((name) => name.startsWith("__reactFiber$"));
      let fiber = (canvas as unknown as Record<string, Fiber | undefined>)[key!];
      while (fiber && !fiber.memoizedProps?.chart) fiber = fiber.return;
      return new WeakRef(fiber!.memoizedProps!.chart!);
    }),
  );
  const open = () => charts.evaluate((all) => all.filter((chart) => chart.deref()).length);
  expect(await open()).toBe(2);

  // React forgets the last element that got an event with the next event, so none may follow.
  await page.mouse.move(-10, -10);
  await page.evaluate(() => history.pushState({}, "", "/growing?kind=loop"));
  await expect(rows).toHaveAttribute("data-rows", "1300000", { timeout: 30_000 });
  await expect(async () => {
    await page.requestGC();
    expect(await open()).toBe(0);
  }).toPass({ timeout: 10_000 });
});
