import { expect, test, type Page } from "@playwright/test";
import { mountedChart } from "../../../scripts/first-point";
import { collectErrors } from "./charts";

let errors: string[];
test.beforeEach(({ page }) => { errors = collectErrors(page); });
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page) {
  await page.goto("/keys");
  const root = page.locator('[data-slot="kvick-chart"]');
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  const chart = await mountedChart(root);
  await root.locator("canvas").focus();
  /** The reading, and where the view shows its x value. */
  const state = () => chart.evaluate(({ resolvedStore: { state } }) => {
    const { hover, axisDomains: { x: { domain } }, renderInput: { plotRects: [plot] } } = state;
    const place = (x: number) => plot.x + ((x - domain[0]) / (domain[1] - domain[0])) * plot.width;
    return hover.active
      ? { x: hover.x as number, canvasX: hover.canvasX as number, place: place(hover.x), domain, right: plot.x + plot.width }
      : { x: undefined, canvasX: 0, place: 0, domain, right: plot.x + plot.width };
  });
  const reading = async () => (await state()).x;
  return { root, state, reading };
}

test("arrow keys go to the side they point to when the newest row comes first", async ({ page }) => {
  const { root, state, reading } = await open(page);
  await page.keyboard.press("Enter");
  await expect.poll(reading).toBe(0);
  await page.keyboard.press("ArrowRight");
  await expect.poll(reading).toBe(1);
  await page.keyboard.press("End");
  await expect.poll(reading).toBe(199);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(reading).toBe(198);
  await page.keyboard.press("Home");
  await expect.poll(reading).toBe(0);

  // The names stand at the right ends of the lines, with a dot on each.
  const names = root.locator('[data-slot="kvick-chart-line-names"]');
  const dots = names.locator(":scope > :nth-child(2) > *");
  await expect(dots).toHaveCount(2);
  const box = (await root.boundingBox())!;
  for (const dot of await dots.all()) {
    await expect(dot).toBeVisible();
    const { x, width } = (await dot.boundingBox())!;
    expect(x + width / 2 - box.x).toBeCloseTo((await state()).right, -1);
  }
});

test("the reading follows the view, and quick keys all count", async ({ page }) => {
  const { root, state, reading } = await open(page);
  const width = async () => { const { domain } = await state(); return domain[1]! - domain[0]!; };
  await page.keyboard.press("Enter");
  for (let step = 0; step < 3; step++) await page.keyboard.press("PageDown");
  await expect.poll(reading).toBe(30);
  const whole = await width();
  // All in one task, so that none waits for the answer to the one before.
  await root.locator("canvas").evaluate((canvas) => {
    for (let press = 0; press < 5; press++) canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => (await width()) / whole).toBeCloseTo(Math.exp(-0.6), 2);
  await expect.poll(async () => { const { canvasX, place } = await state(); return Math.abs(canvasX - place); }).toBeLessThan(1);
  expect(await reading()).toBe(30);
  const dot = root.locator(".kvick-keyboard-cursor > *").first();
  if (await dot.count()) {
    const [box, frame] = [(await dot.boundingBox())!, (await root.boundingBox())!];
    expect(Math.abs(box.x + box.width / 2 - frame.x - (await state()).place)).toBeLessThan(3);
  }
  // Moved out of the view, it goes away.
  for (let press = 0; press < 12; press++) await page.keyboard.press("Control+ArrowRight");
  await expect.poll(reading).toBeUndefined();
  await expect(root.locator('[data-slot="kvick-chart-tooltip"]')).toHaveCount(0);
});

test("the reading stays when the chart gets another size", async ({ page }) => {
  const { state, reading } = await open(page);
  await page.keyboard.press("Enter");
  for (let step = 0; step < 3; step++) await page.keyboard.press("PageDown");
  await expect.poll(reading).toBe(30);
  const { right } = await state();
  await page.setViewportSize({ width: 600, height: 700 });
  await expect.poll(async () => (await state()).right).toBeLessThan(right - 50);
  await expect.poll(async () => { const { canvasX, place } = await state(); return Math.abs(canvasX - place); }).toBeLessThan(1);
  expect(await reading()).toBe(30);
});

test("a selection by keys gives the tool back", async ({ page }) => {
  const { root } = await open(page);
  const canvas = root.locator("canvas");
  for (const end of ["Escape", "Space"]) {
    await page.keyboard.press("s");
    await expect(canvas).toHaveAttribute("data-interaction-tool", "select");
    if (end === "Space") {
      await page.keyboard.down("Space");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.up("Space");
      await expect(root.locator(".kvick-selection-overlay [data-selection-id]")).toHaveCount(1);
    } else await page.keyboard.press(end);
    await expect(canvas).toHaveAttribute("data-interaction-tool", "pan");
  }
});

test("a hidden series can be pointed at in the legend", async ({ page }) => {
  const { root } = await open(page);
  const name = root.getByRole("button", { name: "Falling" });
  await name.click();
  await expect(name).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(2, 2);
  await name.hover();
  await page.waitForTimeout(300);
  await expect(root).toHaveAttribute("data-render-status", "rendered");
});
