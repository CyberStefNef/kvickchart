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
