import { expect, test } from "@playwright/test";

import { span, xDomain } from "./charts";
import { colored, difference, pictureOf } from "./pictures";

test("a heatmap looks the same from a texture as cell by cell", async ({ page }) => {
  await page.goto("/cells");
  const charts = ["Regular cells", "Separate cells"].map((name) =>
    page.locator('[data-slot="kvick-chart"]').filter({ has: page.getByLabel(name) }),
  );
  for (const chart of charts) await expect(chart).toHaveAttribute("data-render-status", "rendered");
  const look = async () => {
    await page.mouse.move(0, 0);
    // The cell beside the others, and the edges of cells that end in the middle of a pixel.
    await expect(async () => {
      const [regular, separate] = [await pictureOf(charts[0]!), await pictureOf(charts[1]!)];
      expect(await colored(regular)).toBeGreaterThan(0.3);
      expect(await difference(regular, separate)).toBeLessThan(0.02);
    }).toPass({ timeout: 10_000, intervals: [100, 250, 500] });
  };
  await look();
  for (const chart of charts) {
    const box = (await chart.boundingBox())!;
    const before = span(await xDomain(chart));
    await page.mouse.move(box.x + 300, box.y + 120);
    for (let step = 0; step < 4; step += 1) await page.mouse.wheel(0, -300);
    await expect.poll(async () => span(await xDomain(chart))).toBeLessThan(before / 2);
  }
  await look();
});
