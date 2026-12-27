import { expect, type Locator, type Page } from "@playwright/test";

/** Scrolls to a chart block and waits until the renderer has drawn it. */
export async function openBlock(page: Page, kind: string): Promise<{ block: Locator; chart: Locator; canvas: Locator }> {
  const block = page.locator(`[data-block="${kind}"]`);
  await block.scrollIntoViewIfNeeded();
  const chart = block.locator('[data-slot="kvick-chart"]');
  await expect(chart, kind).toHaveAttribute("data-render-status", "rendered");
  return { block, chart, canvas: chart.locator("canvas") };
}

/** Counts the colored pixels in a drawn canvas. Axes, grids, and labels are gray, so only marks have color. */
export async function coloredPixels(page: Page, canvas: Locator): Promise<number> {
  const png = (await canvas.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const copy = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = copy.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, copy.width, copy.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [red, green, blue] = pixels.subarray(i, i + 3);
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > 40) count++;
    }
    return count;
  }, png);
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}
