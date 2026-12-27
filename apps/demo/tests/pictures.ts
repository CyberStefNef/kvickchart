import { expect, type JSHandle, type Locator, type Page } from "@playwright/test";

/** What a chart and its labels look like on screen. The pixels stay in the browser. */
export async function pictureOf(chart: Locator, path?: string): Promise<JSHandle<ImageData>> {
  const png = (await chart.screenshot({ path })).toString("base64");
  return chart.page().evaluateHandle(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  }, png);
}

/** The share of pixels that have a color. A chart that shows nothing but its axes and its text is gray. */
export async function colored(picture: JSHandle<ImageData>): Promise<number> {
  return picture.evaluate(({ data }) => {
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [red, green, blue] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > 40) count += 1;
    }
    return count / (data.length / 4);
  });
}

/** The share of pixels that differ between two pictures. */
export async function difference(first: JSHandle<ImageData>, second: JSHandle<ImageData>): Promise<number> {
  return first.evaluate((first, second) => {
    if (first.width !== second.width || first.height !== second.height) throw new Error("The pictures differ in size");
    const [a, b] = [first, second].map((picture) => new Uint32Array(picture.data.buffer));
    return a!.filter((color, index) => color !== b![index]).length / a!.length;
  }, second);
}

/** The pixels of the first canvas, or of the part of it behind `selector`. There are none before it is mounted. */
export async function canvasPixels(page: Page, selector?: string): Promise<JSHandle<ImageData | null>> {
  if (selector) await page.locator(selector).scrollIntoViewIfNeeded();
  return page.evaluateHandle((selector) => {
    const canvas = document.querySelector("canvas");
    const part = selector ? document.querySelector(selector) : canvas;
    if (!canvas?.width || !canvas.height || !part) return null;
    const outer = canvas.getBoundingClientRect();
    const inner = part.getBoundingClientRect();
    const scaleX = canvas.width / outer.width;
    const scaleY = canvas.height / outer.height;
    const x = Math.max(0, Math.floor((inner.left - outer.left) * scaleX));
    const y = Math.max(0, Math.floor((inner.top - outer.top) * scaleY));
    const width = Math.max(1, Math.min(canvas.width - x, Math.ceil(inner.width * scaleX)));
    const height = Math.max(1, Math.min(canvas.height - y, Math.ceil(inner.height * scaleY)));
    const context = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d")!;
    context.drawImage(canvas, 0, 0);
    return context.getImageData(x, y, width, height);
  }, selector);
}

/** Waits until the first canvas, or the part of it behind `selector`, is no longer white. */
export async function expectPainted(page: Page, selector?: string): Promise<void> {
  // Looks at some of the pixels, and at more of them in a small part.
  const [step, least] = selector ? [53, 5] : [97, 0];
  await expect
    .poll(
      async () =>
        (await canvasPixels(page, selector)).evaluate((image, step) => {
          if (!image) return -1;
          let painted = 0;
          for (let i = 0; i < image.data.length; i += 4 * step) {
            const [red, green, blue, alpha] = image.data.subarray(i, i + 4);
            if (alpha !== 0 && (red! < 248 || green! < 248 || blue! < 248)) painted += 1;
          }
          return painted;
        }, step),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(least);
}
