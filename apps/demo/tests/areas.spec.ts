import { expect, test } from "@playwright/test";

test("stacked areas read as what each of them adds", async ({ page }) => {
  await page.goto("/areas");
  const chart = page.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  const canvas = page.getByLabel("Power", { exact: true });
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const readings = chart.getByRole("tooltip").locator(".kvick-reading");
  await expect(readings).toHaveText(["Solar10", "Wind14.6"]);

  await page.mouse.move(0, 0);
  await canvas.focus();
  for (const key of ["Enter", "End", "ArrowDown"]) await page.keyboard.press(key);
  const said = chart.getByRole("status").filter({ hasText: "Hour" });
  await expect(said).toContainText("Wind, Hour 4, Power 4");
});
