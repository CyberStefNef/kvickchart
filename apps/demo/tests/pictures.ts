import type { Locator, Page } from "@playwright/test";

/** The share of pixels that differ between the pictures of two charts, and that have a color at all. */
export async function difference(page: Page, charts: Locator[]) {
  const pictures = [];
  for (const chart of charts) pictures.push((await chart.screenshot()).toString("base64"));
  return page.evaluate(async (pictures) => {
    const [a, b] = await Promise.all(
      pictures.map(async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        return new Uint32Array(context.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer);
      }),
    );
    // A chart that shows nothing but its axes and its text is gray.
    const isColored = (color: number) => {
      const channels = [color & 255, (color >> 8) & 255, (color >> 16) & 255];
      return Math.max(...channels) - Math.min(...channels) > 40;
    };
    return {
      differ: a!.filter((color, index) => color !== b![index]).length / a!.length,
      colored: a!.filter(isColored).length / a!.length,
    };
  }, pictures);
}
