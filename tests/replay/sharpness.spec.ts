import {test, expect} from "@playwright/test";
import {writeFileSync} from "node:fs";
import {rangeField, nullableNumericField} from "../../packages/core/dist/index.js";
import {dispatchInputs, openReplay, settle, smokeCase} from "./runner.mjs";

test.skip(Boolean(process.env.REPLAY_CASE), "Explicit cases exclude framework contracts");
test.use({viewport: {width: 800, height: 600}, deviceScaleFactor: 1});

test("[correctness] dense vertical strokes keep screen width through fractional zoom", async ({page}, info) => {
  const replay = smokeCase();
  // Long monotonic lines and 32 series deliberately enter the dense resident
  // renderer. An isolated near-vertical edge exposes image scaling without
  // confusing stroke width with the density of different source curves.
  const samples = 8193;
  replay.fixture = {kind: "snapshot", snapshot: {
    data: {
      time: rangeField({start: 0, step: 1, length: samples}),
      value: nullableNumericField([{length: samples, presence: Uint8Array.from({length: Math.ceil(samples / 8)}, (_, i) => i === Math.floor(samples / 8) ? 1 : 255), values: Float64Array.from({length: samples}, (_, i) => i < 4096 ? 0 : 100)}]),
    },
    definition: {
      axes: [{id: "time", dimension: "x"}, {id: "value", dimension: "y"}],
      panes: [{id: "main", xAxes: ["time"], yAxes: ["value"]}],
      series: Array.from({length: 32}, (_, i) => ({id: `line-${i}`, type: "line", x: "time", y: "value", xAxis: "time", yAxis: "value", pane: "main", markers: false, stroke: {color: [1, 0, 0, 1], width: 1.6}})),
    },
    surface: {wheelZoom: "focused", wheelZoomMode: "x", dragPan: true},
    layout: {width: 700, height: 500, plots: [{paneId: "main", x: 50, y: 40, width: 600, height: 420}]},
  }};
  await openReplay(page, replay, {wasm: process.env.SHARPNESS_REFERENCE_WASM});
  await settle(page);
  const canvas = page.getByLabel("Replay chart");
  await canvas.focus();
  const box = (await canvas.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const measurements = [];
  const initialStats = await page.evaluate(() => window.__probe.requests.filter((r: any) => r.type === "render").map((r: any) => r.stats));
  expect(initialStats.some((stats: any) => stats?.renderer?.rawPoints === samples * 32)).toBe(true);
  writeFileSync(info.outputPath("stats.json"), JSON.stringify(initialStats, null, 2));
  const view = () => page.evaluate(() => {
    const [start, end] = window.__replay.observe().domains.time;
    const { delivered, requests } = window.__probe;
    return {
      span: end - start,
      wheels: delivered.filter((event: any) => event.type === "wheel").length,
      frames: requests.filter((r: any) => r.previewPresented || r.stats?.renderer?.presented).length,
    };
  });
  for (const [name, delta] of [["initial", 0], ["fractional", -470], ["deeper", -800], ["out", 900]] as const) {
    if (delta) {
      const before = await view();
      await dispatchInputs(cdp, [{type: "wheel", at: 0, x: .5, y: .5, deltaX: 0, deltaY: delta, deltaMode: 0, buttons: 0}], box);
      // The browser can deliver the wheel after it has answered the command.
      await page.waitForFunction((wheels) => window.__probe.delivered.filter((event: any) => event.type === "wheel").length > wheels, before.wheels);
      await settle(page);
      const after = await view();
      expect(Math.sign(after.span - before.span), `${name}: direction of the zoom`).toBe(Math.sign(delta));
      expect(after.frames, `${name}: a new picture`).toBeGreaterThan(before.frames);
    }
    const png = await canvas.screenshot({path: info.outputPath(`${name}.png`)});
    const profile = await page.evaluate(async encoded => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
      const target = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = target.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      const widths = [];
      for (const y of [180, 220, 260, 300]) {
        const row = ctx.getImageData(50, y, 600, 1).data;
        const ink = [];
        for (let x = 0; x < 600; x++) if (row[x*4]! - Math.max(row[x*4+1]!, row[x*4+2]!) > 12) ink.push(x);
        widths.push(ink.length ? ink.at(-1)! - ink[0]! + 1 : 0);
      }
      bitmap.close();
      return widths;
    }, png.toString("base64"));
    measurements.push({name, widths: profile});
    // 1.6 px + 0.5 px native antialiasing on each edge = 2.6 px support,
    // covering at most three pixel centers. Repeated opaque strokes cannot
    // extend that support; image scaling and blending can.
    for (const width of profile) {
      expect.soft(width, `${name}: visible stroke`).toBeGreaterThan(0);
      expect.soft(width, `${name}: stroke footprint in physical pixels`).toBeLessThanOrEqual(3);
    }
  }
  writeFileSync(info.outputPath("widths.json"), JSON.stringify(measurements, null, 2));
  await info.attach("stroke-widths", {body: JSON.stringify(measurements, null, 2), contentType: "application/json"});
});
