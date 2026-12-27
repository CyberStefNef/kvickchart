import { expect, test } from "@playwright/test";

import { difference } from "./pictures";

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
      const { differ, colored } = await difference(page, charts);
      expect(colored).toBeGreaterThan(0.3);
      expect(differ).toBeLessThan(0.02);
    }).toPass({ timeout: 10_000, intervals: [100, 250, 500] });
  };
  await look();
  for (const chart of charts) {
    const box = (await chart.boundingBox())!;
    await page.mouse.move(box.x + 300, box.y + 120);
    for (let step = 0; step < 4; step += 1) await page.mouse.wheel(0, -300);
  }
  await look();
});
