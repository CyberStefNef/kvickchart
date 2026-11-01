import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

async function drag(page: Page, start: { x: number; y: number }, end: { x: number; y: number }) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ ...start, id: 1 }],
    });
    for (let step = 1; step <= 5; step++)
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            id: 1,
            x: start.x + ((end.x - start.x) * step) / 5,
            y: start.y + ((end.y - start.y) * step) / 5,
          },
        ],
      });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

for (const tool of ["select", "zoom"] as const) {
  test(`audit gap: the ${tool} tool accepts an explicit one-finger touch gesture`, async ({
    page,
  }, info) => {
    test.fail(
      true,
      "Touch navigation bypasses the active selection/box zoom tool and pans instead.",
    );
    await page.goto(`/?tool=${tool}`);
    const root = page.locator(".chart-root");
    await expect(root).toHaveAttribute("data-render-status", "rendered");
    await expect(root.locator("canvas")).toHaveAttribute("data-interaction-tool", tool);
    const plot = page.locator('[data-demo-pane-id="main"] .plot-area');
    await plot.scrollIntoViewIfNeeded();
    const bounds = (await plot.boundingBox())!;
    const start = { x: bounds.x + bounds.width * 0.2, y: bounds.y + bounds.height * 0.5 };
    const end = { x: bounds.x + bounds.width * 0.65, y: start.y };
    await drag(page, start, end);
    await page.screenshot({ path: info.outputPath(`${tool}-touch.png`) });
    if (tool === "select") {
      await expect(page.locator(".kvick-selection-overlay [data-selection-id]")).toHaveCount(1, {
        timeout: 1000,
      });
    } else {
      // Pan retains its span; box zoom must shrink to the drawn interval.
      await expect
        .poll(
          async () => {
            const value = await page
              .locator(".external-domain-meter")
              .getAttribute("data-external-time-domain");
            return value;
          },
          { timeout: 1000 },
        )
        .not.toBe("data");
      // The renderer's actual resolved viewport is visible through its DOM ticks.
      const values = await root.evaluate((element) => {
        const key = Object.keys(element).find((key) => key.startsWith("__reactFiber$"))!;
        let fiber = (element as any)[key];
        while (fiber && !fiber.memoizedProps?.chart) fiber = fiber.return;
        return fiber.memoizedProps.chart.resolvedStore.state.axisDomains.timeAxis.domain;
      });
      expect(values[1] - values[0]).toBeLessThan(239 * 60_000 * 0.8);
    }
  });
}

test("audit records phone layout overflow and control sizes in the development demo", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(page.locator(".chart-root")).toHaveAttribute("data-render-status", "rendered");
  const layout = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    undersized: Array.from(document.querySelectorAll("button"))
      .filter((button) => {
        const bounds = button.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0 && (bounds.width < 44 || bounds.height < 44);
      })
      .map((button) => ({
        label: button.getAttribute("aria-label") ?? button.textContent,
        height: button.getBoundingClientRect().height,
      })),
  }));
  const report = info.outputPath("demo-mobile-layout.json");
  await writeFile(report, JSON.stringify(layout, null, 2));
  await info.attach("demo-mobile-layout.json", { path: report, contentType: "application/json" });
  await page.screenshot({ path: info.outputPath("demo-phone.png"), fullPage: true });
});
