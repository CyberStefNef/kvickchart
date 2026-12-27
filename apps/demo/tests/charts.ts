import { expect, type Page } from "@playwright/test";

/** Scrolls to a chart of `/marks` and waits until the renderer has drawn it. */
export async function markFor(page: Page, kind: string) {
  const section = page.locator(`[data-mark="${kind}"]`);
  await section.scrollIntoViewIfNeeded();
  const chart = section.locator('[data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered");
  return { section, chart };
}

/** Waits until the chart of the start page has drawn its last change. */
export async function expectRendererReady(page: Page): Promise<void> {
  await expect(async () => {
    const status = await page.evaluate(() => {
      const root = document.querySelector(".chart-root");
      return {
        core: root?.getAttribute("data-core-status"),
        surface: root?.getAttribute("data-surface-status"),
        render: root?.getAttribute("data-render-status"),
        error: root?.getAttribute("data-status-error"),
      };
    });
    expect(status).toEqual({ core: "ready", surface: "ready", render: "rendered", error: null });
  }).toPass({ timeout: 20_000 });
}

/** The errors that the page throws, and with `logged` also those in its console. */
export function collectErrors(page: Page, { logged = false } = {}): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (logged) {
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
  }
  return errors;
}
