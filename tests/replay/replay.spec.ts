import { test, expect } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseReplay } from "./support/case.ts";
import { runReplay } from "./runner.mjs";
// Native traces, checkpoints and the source replay are already retained.
// Playwright tracing additionally captures the entire large response body.
test.use({ trace: "off" });
const files = process.env.REPLAY_CASE
  ? [resolve(process.env.REPLAY_CASE)]
  : readdirSync(resolve(import.meta.dirname, "cases"))
      .filter((f) => f.endsWith(".replay.json"))
      .sort()
      .map((f) => resolve(import.meta.dirname, "cases", f));
const ids = new Set();
for (const file of files) {
  const replay = parseReplay(readFileSync(file, "utf8"));
  if (ids.has(replay.id)) throw new Error(`Duplicate replay id: ${replay.id}`);
  ids.add(replay.id);
  test.describe(replay.id, () => {
    test.use({
      viewport: { width: replay.viewport.width, height: replay.viewport.height },
      deviceScaleFactor: replay.viewport.deviceScaleFactor,

    });
    test(`${replay.runs.map((r) => `[${r}]`).join(" ")} ${replay.title}`, async ({
      page,
    }, info) => {
      const report = await runReplay(page, replay, info, (name, run) => test.step(name, run), file);
      expect(report.failures, JSON.stringify(report, null, 2)).toEqual([]);
    });
  });
}
