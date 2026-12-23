import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseReplay, stringifyReplay } from "./support/case.ts";
import { installProbe, settle } from "./runner.mjs";

test.skip(Boolean(process.env.REPLAY_CASE), "An explicit case excludes framework contract tests");
test.use({ viewport: { width: 1200, height: 700 } });

const samples = 60_000;
const series = {
  line: [{ type: "line", y: "a", markers: false }],
  mixed: [
    { type: "area", y: "a", baseline: 0 },
    { type: "scatter", y: "b", marker: { radius: 2 } },
    { type: "line", y: "b", markers: false },
  ],
} as const;

function source(kind: keyof typeof series, growth: number): string {
  const replay = parseReplay(readFileSync(new URL("./cases/raw-sensor-zoom-smoke.replay.json", import.meta.url), "utf8"));
  replay.fixture = {
    kind: "snapshot",
    snapshot: {
      data: {
        time: { kind: "range", start: 0, step: 1, length: samples },
        a: Float64Array.from({ length: samples }, (_, i) => 40 * Math.sin(i * 0.0007) + 9 * Math.sin(i * 0.31)),
        b: Float64Array.from({ length: samples }, (_, i) => 30 * Math.cos(i * 0.0011) + 3 * Math.sin(i * 0.17)),
      },
      definition: {
        axes: [{ id: "time", dimension: "x" }, { id: "value", dimension: "y" }],
        panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
        series: series[kind].map((s, i) => ({
          ...s, id: `s${i}`, x: "time", xAxis: "time", yAxis: "value", pane: "main",
          color: [[0.1, 0.4, 0.8, 1], [0.8, 0.3, 0.1, 1], [0.1, 0.6, 0.3, 1]][i],
        })),
      },
      initialState: { axisDomains: { value: { source: "fixed", domain: [-60, 60] } } },
      surface: {},
      layout: {
        width: 800 + growth, height: 500,
        plots: [{ paneId: "main", x: 60, y: 30, width: 720 + growth, height: 420 }],
      },
    },
  } as typeof replay.fixture;
  return stringifyReplay(replay);
}

async function open(page: Page, body: string): Promise<void> {
  await page.addInitScript(installProbe);
  await page.route("**/case.json", (r) => r.fulfill({ contentType: "application/json", body }));
  if (process.env.REPLAY_REFERENCE_WASM) {
    const wasm = readFileSync(process.env.REPLAY_REFERENCE_WASM);
    await page.route("**/*.wasm", (r) => r.fulfill({ contentType: "application/wasm", body: wasm }));
  }
  await page.goto("/");
  await settle(page);
}

/** Counts drawn pixels of the second chart and pixels that differ from the first. */
async function compare(evaluator: Page, charts: Page[]) {
  const images = await Promise.all(
    charts.map((p) => p.getByLabel("Replay chart").screenshot().then((png) => png.toString("base64"))),
  );
  return evaluator.evaluate(async (images) => {
    const [a, b] = await Promise.all(images.map(async (encoded) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    }));
    let ink = 0, changed = 0;
    for (let i = 0; i < b!.data.length; i += 4) {
      const delta = Math.max(...[0, 1, 2].map((c) => Math.abs(a!.data[i + c]! - b!.data[i + c]!)));
      if (Math.min(b!.data[i]!, b!.data[i + 1]!, b!.data[i + 2]!) < 200) ink++;
      if (delta > 64) changed++;
    }
    return { sizes: [a!.width, a!.height, b!.width, b!.height], ink, changed };
  }, images);
}

for (const kind of ["line", "mixed"] as const) {
  test(`[correctness] resizing a dense ${kind} chart transforms the resident scene`, async ({ page, context }) => {
    const growth = 240;
    await open(page, source(kind, 0));
    const start = await page.evaluate(() => window.__probe.requests.length);
    for (let step = 1; step <= 12; step++) {
      await page.evaluate((delta) => {
        const root = document.querySelector<HTMLElement>("[data-replay-root]")!;
        const pane = [...root.children].find((e) => (e as HTMLElement).style.left === "60px") as HTMLElement;
        root.style.width = `${800 + delta}px`;
        pane.style.width = `${720 + delta}px`;
      }, (growth * step) / 12);
      await page.waitForTimeout(32);
    }
    // A slow software renderer can delay the resize itself beyond the quiet period settle waits for.
    await page.waitForFunction(({ start, width }) => {
      const requests = window.__probe.requests.slice(start);
      const last = requests.findLastIndex((r: any) => r.type === "resize" && r.width === width);
      return last >= 0 && requests.slice(last).some((r: any) => r.type === "render" && r.stats);
    }, { start, width: 800 + growth }, { timeout: 60_000 });
    await settle(page);
    const { renders, errors, failed } = await page.evaluate((start) => {
      const requests = window.__probe.requests.slice(start);
      return {
        renders: requests.filter((r: any) => r.type === "render").map((r: any) => r.stats?.renderer),
        failed: requests.filter((r: any) => r.error),
        errors: window.__probe.errors,
      };
    }, start);
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
    expect(renders.length).toBeGreaterThan(0);
    // A rebuilt scene reports "native-scene-cached"; every resize step must transform instead.
    for (const stats of renders) expect(stats.path).toMatch(/^native-(axis|pane-zoom|pane-pan)-preview/);

    const fresh = await context.newPage();
    await open(fresh, source(kind, growth));
    // A completed render is submitted, but the browser may display it later.
    await expect(async () => {
      const result = await compare(fresh, [page, fresh]);
      expect(result.sizes).toEqual([800 + growth, 500, 800 + growth, 500]);
      expect(result.ink).toBeGreaterThan(5_000);
      // Reduced strokes may differ along antialiased edges, never in position.
      expect(result.changed / result.ink).toBeLessThan(0.01);
    }).toPass({ timeout: 20_000 });
  });
}
