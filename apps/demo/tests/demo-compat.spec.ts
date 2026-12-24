import { expect, test, type Page } from "@playwright/test";

test.skip(
  process.env.KVICKCHART_TEST_PRODUCTION !== "1",
  "The compatibility smoke test validates built production assets",
);

test("loads the production worker and renders through WebGL", async ({
  context,
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const assetResponses: Array<{
    readonly contentType: string | undefined;
    readonly status: number;
    readonly url: string;
  }> = [];

  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  context.on("response", (response) => {
    const url = response.url();
    if (/\/(?:worker-[^/]+\.js|kvickchart_bg-[^/]+\.wasm)$/.test(new URL(url).pathname)) {
      assetResponses.push({
        contentType: response.headers()["content-type"],
        status: response.status(),
        url,
      });
    }
  });

  await page.goto("/");

  const root = page.locator(".chart-root");
  await expect(root).toHaveAttribute("data-core-status", "ready");
  await expect(root).toHaveAttribute("data-surface-status", "ready", {
    timeout: 20_000,
  });
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  await expect(root).toHaveAttribute("data-frame-backend", "webgl");
  await expectCanvasPainted(page);

  const plot = await page.locator(".plot-area").first().boundingBox();
  expect(plot).not.toBeNull();
  await page.mouse.move(
    plot!.x + plot!.width * 0.5,
    plot!.y + plot!.height * 0.5,
  );
  await expect(page.locator(".hover-row")).not.toHaveCount(0);
  await page.mouse.move(0, 0);

  const surface = page.locator("canvas").first();
  await surface.focus();
  await page.keyboard.press("Enter");
  await expect(surface).toHaveAttribute("data-exploring", "true");
  await page.keyboard.press("Home");
  const firstTime = await page.locator(".hover-time").textContent();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => page.locator(".hover-time").textContent())
    .not.toBe(firstTime);
  await page.keyboard.press("Escape");

  // The surface is destroyed on pagehide and must come back from the bfcache.
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
  );
  await expect(root).toHaveAttribute("data-surface-status", "unmounted");
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await expect(root).toHaveAttribute("data-surface-status", "ready", {
    timeout: 20_000,
  });
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  await expectCanvasPainted(page);

  const wasm = assetResponses.find(({ url }) => url.endsWith(".wasm"));
  expect(wasm).toMatchObject({
    status: 200,
  });
  expect(wasm?.contentType).toContain("application/wasm");
  expect(assetResponses.some(({ url, status }) =>
    /\/worker-[^/]+\.js$/.test(new URL(url).pathname) && status === 200
  )).toBe(true);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("recovers its status after the browser restores a lost WebGL context", async ({
  context,
  page,
}) => {
  // The canvas belongs to the worker, so its script has to expose the context.
  await context.route(/\/worker-[^/]+\.js$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: `const getContext = OffscreenCanvas.prototype.getContext;
OffscreenCanvas.prototype.getContext = function (...args) {
  const context = getContext.apply(this, args);
  if (context?.getExtension) self.testContext = context.getExtension("WEBGL_lose_context") ?? self.testContext;
  return context;
};
${await response.text()}`,
    });
  });
  await page.goto("/");
  const root = page.locator(".chart-root");
  await expect(root).toHaveAttribute("data-render-status", "rendered", { timeout: 20_000 });

  type TestWorker = { testContext: { loseContext(): void; restoreContext(): void } };
  const [worker] = page.workers();
  await worker!.evaluate(() => (self as unknown as TestWorker).testContext.loseContext());
  // Anything that draws now fails.
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(root).toHaveAttribute("data-render-status", "failed");

  await worker!.evaluate(() => (self as unknown as TestWorker).testContext.restoreContext());
  await expect(root).toHaveAttribute("data-render-status", "rendered");
  await expect(root).toHaveAttribute("data-surface-status", "ready");
  await expectCanvasPainted(page);
});

async function expectCanvasPainted(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.locator("canvas").first().evaluate((canvas) => {
          if (!(canvas instanceof HTMLCanvasElement)) {
            return 0;
          }
          const copy = document.createElement("canvas");
          copy.width = canvas.width;
          copy.height = canvas.height;
          const context = copy.getContext("2d");
          if (!context) {
            return 0;
          }
          context.drawImage(canvas, 0, 0);
          const pixels = context.getImageData(0, 0, copy.width, copy.height).data;
          let painted = 0;
          for (let index = 0; index < pixels.length; index += 4 * 97) {
            if (
              pixels[index + 3] !== 0 &&
              (pixels[index] < 248 || pixels[index + 1] < 248 || pixels[index + 2] < 248)
            ) {
              painted += 1;
            }
          }
          return painted;
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);
}
