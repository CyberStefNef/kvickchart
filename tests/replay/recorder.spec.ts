import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseReplay, stringifyReplay } from "./support/case.ts";
import { installProbe, settle, dispatchInputs, runReplay } from "./runner.mjs";

test.skip(Boolean(process.env.REPLAY_CASE), "An explicit case excludes framework contract tests");
test("[correctness] a captured session becomes a self-contained case with checkpoints", async ({
  page,
}, info) => {
  const source = parseReplay(
    readFileSync(new URL("./cases/raw-sensor-zoom-smoke.replay.json", import.meta.url), "utf8"),
  );
  await page.setViewportSize(source.viewport);
  await page.addInitScript(installProbe);
  await page.route("**/case.json", (r) =>
    r.fulfill({ contentType: "application/json", body: stringifyReplay(source) }),
  );
  await page.goto("/?record=1");
  await settle(page);
  const canvas = page.getByLabel("Replay chart");
  await canvas.focus();
  const box = await canvas.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    window.__recorder = window.__replay.record();
  });
  await dispatchInputs(
    cdp,
    [
      { type: "move", at: 0, x: 0.5, y: 0.5, buttons: 0 },
      { type: "wheel", at: 100, x: 0.5, y: 0.5, deltaX: 0, deltaY: -240, deltaMode: 0, buttons: 0 },
    ],
    box,
  );
  // CDP acknowledgement can precede compositor delivery of a wheel event.
  // Start the checkpoint only after the recorder has actually received it.
  await page.waitForFunction(() => window.__probe.delivered.some((event) => event.type === "wheel"));
  await settle(page);
  await page.evaluate(() =>
    window.__recorder.checkpoint("zoom", {
      rendered: true,
      minLineSegments: 1,
      domainsChanged: ["time"],
    }),
  );
  await dispatchInputs(
    cdp,
    [
      { type: "down", at: 0, x: 0.5, y: 0.5, button: 0, buttons: 1 },
      { type: "move", at: 100, x: 0.6, y: 0.5, buttons: 1 },
      { type: "up", at: 200, x: 0.6, y: 0.5, button: 0, buttons: 0 },
    ],
    box,
  );
  await page.waitForFunction(() => window.__probe.delivered.some((event) => event.type === "pointerup"));
  // Headed Chromium can deliver a final hover move after releasing capture.
  // Let the actual delivered sequence finish before asking for a checkpoint.
  await settle(page);
  const text = await page.evaluate(async () =>
    window.__replay.encode(
      await window.__recorder.finish({
        rendered: true,
        minLineSegments: 1,
        domainsChanged: ["time"],
      }),
    ),
  );
  const recording = parseReplay(text);
  expect(recording.phases).toHaveLength(2);
  expect(recording.fixture.kind).toBe("snapshot");
  expect(recording.provenance.kind).toBe("recorded");
  expect(recording.phases[0].events.find((e) => e.type === "wheel")?.deltaY).toBe(-240);
  expect(recording.phases[1].events.filter((e) => e.buttons !== 0 || e.type === "up").map((e) => e.type)).toEqual(["down", "move", "up"]);
  await page.unroute("**/case.json");
  const report = await runReplay(page, recording, info, (name, run) => test.step(name, run));
  expect(report.failures, JSON.stringify(report)).toEqual([]);
});
