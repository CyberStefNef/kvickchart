import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseReplay, stringifyReplay } from "./support/case.ts";
import { installProbe, settle } from "./runner.mjs";

test.skip(Boolean(process.env.REPLAY_CASE), "An explicit case excludes framework contract tests");
test("[correctness] independent value axes use resident transforms during held dense gestures", async ({ page }) => {
  const source = parseReplay(readFileSync(new URL("./cases/raw-sensor-zoom-smoke.replay.json", import.meta.url), "utf8"));
  const samples = 20_000;
  const series = Array.from({ length: 12 }, (_, i) => ({
    id: `signal-${i}`, type: "line" as const, x: "time", y: `signal-${i}`,
    xAxis: "time", yAxis: i < 6 ? "a" : "b", pane: "main", markers: false as const,
    color: i < 6 ? [0.8, 0.1, 0.2, 1] as const : [0.1, 0.3, 0.8, 1] as const,
  }));
  source.fixture = {
    kind: "snapshot",
    snapshot: {
      data: {
        time: { kind: "range", start: 1_788_134_400_000, step: 60_000, length: samples },
        ...Object.fromEntries(series.map((s, i) => [s.y,
          Float64Array.from({ length: samples }, (_, n) => 50 + i + 10 * Math.sin(n * 0.017 + i)),
        ])),
      },
      definition: {
        axes: [{ id: "time", type: "time", dimension: "x" }, { id: "a", dimension: "y" }, { id: "b", dimension: "y" }],
        panes: [{ id: "main", xAxes: ["time"], yAxes: ["a", "b"] }], series,
      },
      initialState: { axisDomains: { a: { source: "fixed", domain: [0, 100] }, b: { source: "fixed", domain: [0, 100] } } },
      surface: { wheelZoom: true, dragPan: true },
      layout: { width: 1100, height: 700, plots: [{ paneId: "main", x: 150, y: 30, width: 930, height: 620 }] },
    },
  };
  await page.addInitScript(installProbe);
  await page.route("**/case.json", r => r.fulfill({ contentType: "application/json", body: stringifyReplay(source) }));
  if (process.env.REPLAY_REFERENCE_WASM) {
    const body = readFileSync(process.env.REPLAY_REFERENCE_WASM);
    await page.route("**/*.wasm", route => route.fulfill({ contentType: "application/wasm", body }));
  }
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => window.__replay?.error() ?? window.__replay?.observe().rendered), { timeout: 15000 }).toBe(true);
  await settle(page);
  const initial = await page.evaluate(() => window.__replay.observe());
  const axis = page.locator('[data-axis-id="a"][data-axis-navigation]');
  const box = (await axis.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
  const start = await page.evaluate(() => window.__probe.requests.length);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + i * 5);
    await page.waitForTimeout(16);
  }
  // Check while held, before pointer-up can hide a missing live preview.
  await expect.poll(() => page.evaluate((start) => window.__probe.requests.slice(start).some((r: any) => r.stats?.renderer?.path === "native-pane-pan-preview"), start)).toBe(true);
  const held = await page.evaluate(() => window.__replay.observe());
  expect(held.domains.a).not.toEqual(initial.domains.a);
  expect(held.domains.b).toEqual(initial.domains.b);
  expect(held.domains.time).toEqual(initial.domains.time);
  await page.mouse.up();
  await settle(page);
  for (const delta of [-30, -30, 30]) {
    // Auto-sized tick lanes can change width after a pan. Target the current
    // axis lane rather than accidentally scrolling its neighbor's old bounds.
    const lane = (await axis.boundingBox())!;
    await page.mouse.move(lane.x + lane.width / 2, lane.y + lane.height / 2);
    await page.mouse.wheel(0, delta);
    await settle(page);
  }
  const result = await page.evaluate((start) => ({
    observation: window.__replay.observe(),
    requests: window.__probe.requests.slice(start),
    errors: window.__probe.errors,
  }), start);
  expect(result.observation.domains.b).toEqual(initial.domains.b);
  expect(result.observation.domains.time).toEqual(initial.domains.time);
  expect(result.requests.some((r: any) => r.stats?.renderer?.path === "native-pane-zoom-preview")).toBe(true);
  expect(result.requests.filter((r: any) => r.error)).toEqual([]);
  expect(result.errors).toEqual([]);
});
