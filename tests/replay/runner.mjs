import { createServer } from "node:http";
import { createReadStream, readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  assertReplayObservation,
  parseReplay,
  stringifyReplay,
} from "./support/case.ts";
import {
  summarize,
  mouseCommand,
  checkBudgets,
  chartFrameIntervals,
  countLiveRenders,
} from "./metrics.mjs";

function installProbe() {
  const probe = (window.__probe = {
    pending: 0,
    requests: [],
    delivered: [],
    errors: [],
    lastActivity: performance.now(),
    frames: [],
  });
  const Worker = window.Worker;
  let workerId = 0;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      const id = ++workerId,
        pending = new Map(),
        post = this.postMessage.bind(this);
      this.postMessage = (data, ...rest) => {
        if (data?.id !== undefined) {
          pending.set(data.id, {
            worker: id,
            id: data.id,
            type: data.type,
            ...(data.type === "resize" && { width: data.payload?.width }),
            preview: data.type === "axisDomainProposal" && data.payload?.preview === true && ["wheel", "pan", "pinch"].includes(data.payload.type),
            start: performance.now(),
          });
          probe.pending++;
          probe.lastActivity = performance.now();
        }
        try {
          return post(data, ...rest);
        } catch (error) {
          probe.errors.push(String(error));
          throw error;
        }
      };
      this.addEventListener("message", ({ data }) => {
        const entry = pending.get(data?.id);
        if (!entry) return;
        const end = performance.now();
        probe.requests.push({
          ...entry,
          end,
          duration: end - entry.start,
          handled: data.handledMs,
          stats: data.result?.value?.stats,
          // Active preview acknowledgements wait for native presentation;
          // superseded proposals return inactive and never count as a frame.
          previewPresented: entry.preview && data.result?.status === "ok" && data.result.value?.active === true,
          error:
            data.error ??
            (data.result?.status === "error" ? data.result.error : undefined),
        });
        pending.delete(data.id);
        probe.pending--;
        probe.lastActivity = end;
      });
      this.addEventListener("error", (e) => probe.errors.push(e.message));
    }
  };
  for (const type of [
    "pointermove",
    "pointerdown",
    "pointerup",
    "wheel",
    "keydown",
    "keyup",
  ])
    document.addEventListener(
      type,
      (e) => {
        if (e.target instanceof HTMLCanvasElement)
          probe.delivered.push({
            type,
            at: performance.now(),
            timestamp: e.timeStamp,
          });
      },
      { capture: true, passive: true },
    );
  let last;
  function frame(now) {
    if (last !== undefined) probe.frames.push({ at: now, ms: now - last });
    last = now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
/** A small valid case, for tests that bring their own fixture or phases. */
export function smokeCase() {
  return parseReplay(readFileSync(new URL("./cases/raw-sensor-zoom-smoke.replay.json", import.meta.url), "utf8"));
}
/**
 * Opens the fixture page with a case. `wasm` is the file of another renderer to compare with.
 * @param {import("@playwright/test").Page} page
 * @param {import("./support/case.ts").ReplayCase} replay
 * @param {{ path?: string, wasm?: string }} [options]
 */
export async function openReplay(page, replay, { path = "/", wasm } = {}) {
  await page.addInitScript(installProbe);
  await page.route("**/case.json", (route) =>
    route.fulfill({ contentType: "application/json", body: stringifyReplay(replay) }),
  );
  if (wasm) await page.route("**/*.wasm", (route) => route.fulfill({ contentType: "application/wasm", path: wasm }));
  await page.goto(path);
}
export async function settle(page) {
  await page.waitForFunction(
    () =>
      window.__probe.pending === 0 &&
      performance.now() - window.__probe.lastActivity > 750 &&
      window.__replay?.observe().rendered,
    undefined,
    { timeout: 60000 },
  );
}
export async function dispatchInputs(cdp, events, box) {
  const start = performance.now(),
    dispatched = [],
    promises = [];
  for (const event of events) {
    const remaining = start + event.at - performance.now();
    if (remaining > 0) await delay(remaining);
    dispatched.push({
      type: event.type,
      scheduled: event.at,
      late: Math.max(0, performance.now() - start - event.at),
    });
    const { method, params } = mouseCommand(event, box);
    // Browser acknowledgements never pace input. All operations settle before the phase checkpoint.
    promises.push(cdp.send(method, params));
    promises.at(-1).catch(() => {});
  }
  await Promise.all(promises);
  return dispatched;
}
/**
 * @param {import("@playwright/test").Page} page
 * @param {import("./support/case.ts").ReplayCase} replay
 * @param {import("@playwright/test").TestInfo} info
 * @param {(name: string, run: () => Promise<void>) => Promise<void>} step
 * @param {string} [sourceFile]
 */
export async function runReplay(page, replay, info, step, sourceFile) {
  const caseFile = sourceFile ?? info.outputPath("recorded-case.replay.json");
  if (!sourceFile) await writeFile(caseFile, stringifyReplay(replay));
  const caseHash = createHash("sha256");
  for await (const chunk of createReadStream(caseFile)) caseHash.update(chunk);
  // Stream snapshots over loopback. Route.fulfill sends its body through CDP
  // as base64 and can exhaust browser memory for real 100+ MiB recordings.
  const caseServer = createServer((_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "application/json");
    const stream = createReadStream(caseFile);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  });
  await new Promise((resolve, reject) => {
    caseServer.once("error", reject);
    caseServer.listen(0, "127.0.0.1", resolve);
  });
  const caseUrl = `http://127.0.0.1:${caseServer.address().port}/case.json`;
  const performanceRun = info.project.name === "performance";
  const errors = [],
    phases = [],
    traceEvents = [];
  const report = {
    id: replay.id,
    caseSha256: caseHash.digest("hex"),
    buildSha256: process.env.REPLAY_BUILD_HASH,
    profiled: process.env.REPLAY_PROFILE === "1",
    videoRecorded: process.env.REPLAY_VIDEO === "1",
    project: info.project.name,
    repeat: info.repeatEachIndex,
    browser: page.context().browser().version(),
    browserProfile: process.env.REPLAY_HEADED === "1" ? "headed-default" : "headless-gpu",
    browserArgs: info.project.use.launchOptions?.args ?? [],
    provenance: replay.provenance,
    phases,
    errors,
    failures: [],
  };
  // Controlled renderer comparison; the fixture and budgets stay unchanged.
  if (process.env.REPLAY_REFERENCE_WASM) {
    const body = await readFile(process.env.REPLAY_REFERENCE_WASM);
    report.referenceWasmSha256 = createHash("sha256").update(body).digest("hex");
    await page.route("**/*.wasm", route => route.fulfill({contentType: "application/wasm", body}));
  }
  if (process.env.REPLAY_STREAM_FILE && replay.fixture.kind === "snapshot" && replay.fixture.snapshot.stream) {
    const request = replay.fixture.snapshot.stream.request;
    await page.context().route(request.url, route => route.fulfill({ status: 303, headers: { location: `${info.project.use.baseURL}/source.columns` } }));
    report.streamFixture = process.env.REPLAY_STREAM_FILE;
  }
  let cdp,
    tracing = false;
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /KvickChart GPU error|WebGL|context lost/i.test(message.text())
    )
      if (!errors.includes(message.text())) errors.push(message.text());
  });
  await page.addInitScript(installProbe);
  await page.route("**/case.json", (route) =>
    route.fulfill({ status: 307, headers: { location: caseUrl } }),
  );
  try {
    report.gpu = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2"),
        ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unavailable";
    });
    if (
      performanceRun &&
      /swiftshader|llvmpipe|software|unavailable/i.test(report.gpu)
    )
      throw new Error(
        `Hardware GPU required for performance cases; found ${report.gpu}`,
      );
    await page.goto("/");
    await settle(page);
    const canvas = page
      .getByRole("img", { name: "Replay chart" })
      .or(page.getByLabel("Replay chart"));
    const box = await canvas.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0)
      throw new Error("Replay canvas has no area");
    await canvas.focus();
    cdp = await page.context().newCDPSession(page);
    cdp.on("Tracing.dataCollected", ({ value }) => traceEvents.push(...value));
    await cdp.send("Tracing.start", {
      categories:
        "devtools.timeline,disabled-by-default-devtools.timeline,toplevel,blink.user_timing" +
        (process.env.REPLAY_PROFILE === "1"
          ? ",disabled-by-default-v8.cpu_profiler"
          : ""),
      transferMode: "ReportEvents",
    });
    tracing = true;
    for (const [index, phase] of replay.phases.entries()) {
      await step(phase.name, async () => {
        const initial = await page.evaluate(() => window.__replay.observe());
        initial.pixelDigest = phases.at(-1)?.final.pixelDigest;
        const browserStart = await page.evaluate((i) => {
          performance.mark(`replay-${i}-start`);
          return performance.now();
        }, index);
        const dispatched = await dispatchInputs(cdp, phase.events, box);
        let earlyPng;
        if (phase.expect.pixelsStableAfterMs !== undefined) {
          await delay(phase.expect.pixelsStableAfterMs);
          const earlyPath = info.outputPath(`${index}-early.png`);
          earlyPng = await page.screenshot({ path: earlyPath });
          await info.attach(`${phase.name}-early`, {
            path: earlyPath,
            contentType: "image/png",
          });
        }
        await settle(page);
        const browserEnd = await page.evaluate((i) => {
          performance.mark(`replay-${i}-end`);
          return performance.now();
        }, index);
        // Exporting a long probe can itself exceed a frame. Close the timing
        // window in a separate browser task before serializing observations.
        const final = await page.evaluate(() => ({
          observation: window.__replay.observe(),
          probe: window.__probe,
          error: window.__replay.error(),
        }));
        const requests = final.probe.requests.filter(
          (r) => r.start >= browserStart,
        );
        const lastInputAt =
          final.probe.delivered.filter((e) => e.at >= browserStart).at(-1)
            ?.at ?? browserStart;
        final.observation.liveRenders = countLiveRenders(
          requests, phase.events, performanceRun, lastInputAt, browserEnd,
        );
        const metrics = {
          requests: summarize(requests, "type", "duration"),
          dispatch: summarize(dispatched, null, "late").all,
          // Exclude checkpoint waits/readback and the frame straddling phase start.
          inputFrameIntervals: summarize(
            final.probe.frames.filter(
              (f) => f.at - f.ms >= browserStart && f.at <= lastInputAt,
            ),
            null,
            "ms",
          ).all,
          frameIntervals: summarize(
            final.probe.frames.filter((f) => f.at >= browserStart),
            null,
            "ms",
          ).all,
        };
        const screenshot = info.outputPath(`${index}-checkpoint.png`);
        const png = await page.screenshot({ path: screenshot });
        if (
          earlyPng ||
          phase.expect.minColoredPixels !== undefined ||
          phase.expect.pixelsUnchanged ||
          phase.expect.pixelsChanged ||
          replay.phases[index + 1]?.expect.pixelsUnchanged ||
          replay.phases[index + 1]?.expect.pixelsChanged
        ) {
          // Decode the actual screenshot, not renderer counters. Readback and
          // pixel checks happen after the timing window has closed.
          const measurePixels = (png) =>
            page.evaluate(
              async ({ png, box }) => {
                const bitmap = await createImageBitmap(
                  await (await fetch(`data:image/png;base64,${png}`)).blob(),
                );
                const surface = document.createElement("canvas");
                surface.width = bitmap.width;
                surface.height = bitmap.height;
                const ctx = surface.getContext("2d");
                ctx.drawImage(bitmap, 0, 0);
                const dpr = devicePixelRatio;
                const pixels = ctx.getImageData(
                  Math.round(box.x * dpr),
                  Math.round(box.y * dpr),
                  Math.round(box.width * dpr),
                  Math.round(box.height * dpr),
                ).data;
                const digest = async () =>
                  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", pixels)), (b) =>
                    b.toString(16).padStart(2, "0"),
                  ).join("");
                const pixelDigest = await digest();
                // Only the marks have color. Labels and grid lines become black.
                let count = 0;
                for (let i = 0; i < pixels.length; i += 4)
                  if (
                    Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) -
                      Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >
                    24
                  )
                    count++;
                  else pixels.fill(0, i, i + 4);
                bitmap.close();
                return { coloredPixels: count, pixelDigest, markDigest: await digest() };
              },
              { png: png.toString("base64"), box },
            );
          const pixels = await measurePixels(png);
          if (earlyPng)
            final.observation.earlyPixelDigest = (
              await measurePixels(earlyPng)
            ).pixelDigest;
          Object.assign(final.observation, pixels);
        }
        const failures = assertReplayObservation(
          phase.expect,
          final.observation,
          initial,
          metrics.requests,
        );
        // Labels alone also change the picture.
        if (phase.expect.pixelsChanged && final.observation.markDigest === phases.at(-1)?.final.markDigest)
          failures.push("the marks did not change since the previous checkpoint");
        errors.push(
          ...final.probe.errors,
          ...requests
            .filter((r) => r.error)
            .map((r) => JSON.stringify(r.error)),
        );
        if (final.error) errors.push(JSON.stringify(final.error));
        if (final.probe.pending !== 0)
          failures.push("Worker requests still pending at checkpoint");
        phases.push({
          name: phase.name,
          initial,
          final: final.observation,
          metrics,
          failures,
          browserStart,
          browserEnd,
          lastInputAt,
        });
        await info.attach(`${index}-${phase.name}-measurements`, {
          body: JSON.stringify(
            {
              requests,
              dispatched,
              delivered: final.probe.delivered.filter(
                (e) => e.at >= browserStart,
              ),
            },
            null,
            2,
          ),
          contentType: "application/json",
        });
        await info.attach(`${phase.name}-checkpoint`, {
          path: screenshot,
          contentType: "image/png",
        });
        // Keep all phases and artifacts even when semantic checks fail.
      });
    }
  } catch (error) {
    errors.push(String(error.stack ?? error));
  } finally {
    caseServer.closeAllConnections();
    await new Promise((resolve) => caseServer.close(resolve));
    if (tracing) {
      try {
        const done = new Promise((resolve) =>
          cdp.once("Tracing.tracingComplete", resolve),
        );
        await cdp.send("Tracing.end");
        await done;
        const path = info.outputPath("chrome-trace.json.gz");
        await writeFile(path, gzipSync(JSON.stringify({ traceEvents })));
        await info.attach("chrome-trace", {
          path,
          contentType: "application/gzip",
        });
      } catch (error) {
        errors.push(`Trace collection failed: ${error}`);
      }
    }
    const names = new Map(
      traceEvents
        .filter((e) => e.name === "thread_name")
        .map((e) => [`${e.pid}:${e.tid}`, e.args.name]),
    );
    for (const [index, phase] of phases.entries()) {
      const start = traceEvents.find(
        (e) => e.name === `replay-${index}-start`,
      )?.ts;
      const end = traceEvents.find((e) => e.name === `replay-${index}-end`)?.ts;
      phase.metrics.chartFrameIntervals = chartFrameIntervals(
        traceEvents,
        start,
        start + (phase.lastInputAt - phase.browserStart) * 1000,
      );
      phase.metrics.tasks = summarize(
        traceEvents
          .filter(
            (e) =>
              e.name === "RunTask" &&
              e.ph === "X" &&
              e.ts >= start &&
              e.ts < end,
          )
          .map((e) => ({
            thread: names.get(`${e.pid}:${e.tid}`) ?? `${e.pid}:${e.tid}`,
            ms: e.dur / 1000,
          })),
        "thread",
        "ms",
      );
      phase.failures.push(
        ...checkBudgets(
          replay.phases[index].budgets ?? replay.budgets,
          phase.metrics,
          performanceRun,
        ),
      );
    }
    report.failures = [
      ...errors,
      ...phases.flatMap((p) => p.failures.map((f) => `${p.name}: ${f}`)),
    ];
    if (phases.length !== replay.phases.length)
      report.failures.push("Not all interaction phases completed");
    await writeFile(
      info.outputPath("report.json"),
      JSON.stringify(report, null, 2),
    );
    await info.attach("replay-report", {
      body: JSON.stringify(report, null, 2),
      contentType: "application/json",
    });
    await info.attach("replay-case", {
      body: stringifyReplay(replay),
      contentType: "application/json",
    });
  }
  return report;
}
