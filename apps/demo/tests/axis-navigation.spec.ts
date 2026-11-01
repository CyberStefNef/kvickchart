import { expect, test, type Locator } from "@playwright/test";

async function ticks(lane: Locator) {
  return lane.locator(".kvick-axis-tick").evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        label: element.textContent,
        top: Math.round(rect.top * 10) / 10,
        left: Math.round(rect.left * 10) / 10,
      };
    }),
  );
}

test("native axis lanes pan independently, retain capture and reset without application handlers", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const root = page.locator(".chart-root");
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  const lane = (axisId: string) =>
    page.locator(`.kvick-axis-ticks[data-pane-id="main"][data-axis-id="${axisId}"]`);
  const time = lane("timeAxis");
  const left = lane("temperatureAxis");
  const right = lane("pressureAxis");
  await expect(left.locator(".kvick-axis-tick-label").first()).toBeVisible();
  const leftBefore = await ticks(left);
  const rightBefore = await ticks(right);
  const timeBefore = await ticks(time);
  await right.hover();
  await expect(right).toHaveCSS("cursor", "auto");
  await expect(right).toHaveAttribute("data-navigation-state", "hover");
  const box = (await right.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await expect(right).toHaveAttribute("data-navigation-state", "dragging");
    await expect(right).toHaveCSS("cursor", "auto");
    await page.mouse.move(x - 150, y + 50, { steps: 5 });
    await expect.poll(() => ticks(right)).not.toEqual(rightBefore);
    expect(await ticks(left)).toEqual(leftBefore);
    expect(await ticks(time)).toEqual(timeBefore);
    await page.screenshot({ path: "../../output/axis-navigation/dragging.png" });
    await page.mouse.move(x, y, { steps: 5 });
    await expect.poll(() => ticks(right)).toEqual(rightBefore);
  } finally {
    await page.mouse.up();
  }
  await expect(right).not.toHaveAttribute("data-navigation-state", "dragging");
  await right.hover();
  await page.mouse.wheel(0, -360);
  await expect.poll(() => ticks(right)).not.toEqual(rightBefore);
  expect(await ticks(left)).toEqual(leftBefore);
  await right.dblclick();
  await expect.poll(() => ticks(right)).toEqual(rightBefore);
  const timeBox = (await time.boundingBox())!;
  await page.mouse.move(timeBox.x + timeBox.width / 2, timeBox.y + timeBox.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(timeBox.x + timeBox.width / 2 + 80, timeBox.y + timeBox.height / 2);
    await expect.poll(() => ticks(time)).not.toEqual(timeBefore);
    await expect(page.locator(".external-domain-meter")).toHaveAttribute(
      "data-external-time-source",
      "fixed",
    );
    await expect(time).toHaveAttribute("data-navigation-state", "dragging");
  } finally {
    await page.mouse.up();
  }
  expect(errors).toEqual([]);
});
