import { expect, test, type Page } from "@playwright/test";

type LongTaskSample = {
  readonly startTime: number;
  readonly duration: number;
};

type WorkerPostSample = {
  readonly id: number | undefined;
  readonly type: string | undefined;
  readonly mode: string | undefined;
  readonly preview: boolean | undefined;
  readonly bytes: number;
  readonly transferCount: number;
  readonly time: number;
};

type WorkerResponseSample = {
  readonly id: number;
  readonly type: string | undefined;
  readonly mode: string | undefined;
  readonly preview: boolean | undefined;
  readonly duration: number;
  readonly handledMs: number | undefined;
  readonly time: number;
  readonly stats?: unknown;
};

type PerfProbeSnapshot = {
  readonly longTasks: readonly LongTaskSample[];
  readonly workerPosts: readonly WorkerPostSample[];
  readonly workerResponses: readonly WorkerResponseSample[];
  readonly pendingRequestIds: readonly number[];
};

type PanGestureMeasurement = {
  readonly probe: PerfProbeSnapshot;
};

const MAX_INTERACTION_LONG_TASK_MS = 300;
const MAX_INTERACTION_WORKER_HANDLED_MS = 80;
const MAX_PREVIEW_WORKER_HANDLED_MS = 80;
const MAX_PICK_RESPONSE_MS = 150;
const DEFAULT_LARGE_SAMPLE_COUNT = 1_000_000;
const PAN_SAMPLE_COUNT = envInteger("KVICKCHART_PAN_SAMPLE_COUNT", DEFAULT_LARGE_SAMPLE_COUNT);
const MAX_PAN_COMMIT_WORKER_HANDLED_MS = envNumber("KVICKCHART_MAX_PAN_COMMIT_MS", 80);

test("live trace colors and emphasis use style-only worker paths", async ({ page }) => {
  await installPerfProbe(page);
  await page.goto("/");
  await expectRendererReady(page);
  await waitForWorkerQuiet(page);
  await resetPerfProbe(page);

  const picker = page.locator('[data-series-color-picker="temperature1"]');
  await picker.evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = "#ff0000";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(picker).toHaveValue("#ff0000");
  await expect
    .poll(async () => {
      const probe = await readPerfProbe(page);
      return probe.workerPosts.filter((post) => post.type === "setSeriesStyles").length;
    })
    .toBeGreaterThan(0);
  await waitForCurrentWorkerRequests(page);

  const probe = await readPerfProbe(page);
  expect(probe.workerPosts.some((post) => post.type === "setSeriesStyles")).toBe(true);
  expect(probe.workerPosts.some((post) => post.type === "setRenderInput")).toBe(false);
  expect(maxTransferredBytes(probe.workerPosts)).toBe(0);

  await waitForWorkerQuiet(page);
  await resetPerfProbe(page);
  const mainPlot = await page.locator(".plot-area").first().boundingBox();
  expect(mainPlot).not.toBeNull();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.5,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await page.locator("canvas").first().focus();
  await page.keyboard.press("p");
  await page.getByRole("button", { name: /Highlight / }).first().hover();
  await expect
    .poll(async () => {
      const emphasisProbe = await readPerfProbe(page);
      return emphasisProbe.workerPosts.filter(
        (post) => post.type === "setSeriesEmphasis",
      ).length;
    })
    .toBeGreaterThan(0);
  await waitForCurrentWorkerRequests(page);

  const emphasisProbe = await readPerfProbe(page);
  expect(
    emphasisProbe.workerPosts.some((post) => post.type === "setSeriesEmphasis"),
  ).toBe(true);
  expect(
    emphasisProbe.workerPosts.some((post) => post.type === "setRenderInput"),
  ).toBe(false);
  expect(maxTransferredBytes(emphasisProbe.workerPosts)).toBe(0);
});

test("large data interactions keep numeric columns resident in the worker", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await installPerfProbe(page);
  await page.goto("/");
  await expectRendererReady(page);

  await page.getByRole("tab", { name: "Data" }).click();
  await page.getByLabel("Sample count").fill("1000000");
  await resetPerfProbe(page);
  await page.getByRole("button", { name: "Apply data size" }).click();
  await expect(page.getByText("Set sample count: applied")).toBeVisible();
  await expectRendererReady(page);
  await expect(page.locator(".chart-root")).toHaveAttribute("data-frame-rendered", "true");
  await expectFrameLineSegments(page);
  const applyProbe = await readPerfProbe(page);
  expect(maxTransferredBytes(applyProbe.workerPosts)).toBeGreaterThan(0);

  const surface = page.locator("canvas").first();
  await surface.focus();
  await waitForWorkerQuiet(page);
  await resetPerfProbe(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("PageDown");
  await waitForCurrentWorkerRequests(page);
  const keyboardProbe = await readPerfProbe(page);
  expect(keyboardProbe.workerPosts.some((post) => post.type === "navigatePick")).toBe(true);
  expect(
    maxTransferredBytes(
      keyboardProbe.workerPosts.filter((post) => post.type === "navigatePick"),
    ),
  ).toBe(0);

  await page.getByRole("tab", { name: "State" }).click();
  const mainPlot = await page.locator(".plot-area").first().boundingBox();
  expect(mainPlot).not.toBeNull();
  await waitForWorkerQuiet(page);

  await resetPerfProbe(page);
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.5,
    mainPlot!.y + mainPlot!.height * 0.5,
  );
  await surface.focus();
  for (let index = 0; index < 12; index += 1) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(500);

  const interactionProbe = await readPerfProbe(page);
  await testInfo.attach("large-data-interaction-metrics.json", {
    body: JSON.stringify(
      {
        apply: summarizeProbe(applyProbe),
        interaction: summarizeProbe(interactionProbe),
        frame: await frameDataset(page),
      },
      null,
      2,
    ),
    contentType: "application/json",
  });

  const interactionTransfers = interactionProbe.workerPosts.filter(
    (post) => post.type === "setRenderInput",
  );
  const interactionResponses = interactionWorkerResponses(interactionProbe);
  expect(maxTransferredBytes(interactionTransfers)).toBe(0);
  expectInteractionWorkerPerf(interactionProbe, interactionResponses);
  expect(maxLongTaskMs(interactionProbe.longTasks)).toBeLessThan(MAX_INTERACTION_LONG_TASK_MS);

  await resetPerfProbe(page);
  for (let index = 0; index < 72; index += 1) {
    await page.mouse.wheel(0, -180);
    await page.waitForTimeout(8);
  }
  await page.waitForTimeout(500);
  const deepZoomProbe = await readPerfProbe(page);
  const deepZoomResponses = interactionWorkerResponses(deepZoomProbe);
  await expectFrameLineSegments(page);
  expect(maxTransferredBytes(deepZoomProbe.workerPosts)).toBe(0);
  expect(maxLongTaskMs(deepZoomProbe.longTasks)).toBeLessThan(MAX_INTERACTION_LONG_TASK_MS);
  expectInteractionWorkerPerf(deepZoomProbe, deepZoomResponses);

  await waitForWorkerQuiet(page);
  await resetPerfProbe(page);
  await page.evaluate(() => {
    const win = window as Window & { __kvickPerfProbeHoldPicks?: boolean };
    win.__kvickPerfProbeHoldPicks = true;
  });

  try {
    for (let index = 0; index < 60; index += 1) {
      await page.mouse.move(
        mainPlot!.x + mainPlot!.width * (0.15 + index * 0.01),
        mainPlot!.y + mainPlot!.height * 0.46,
      );
      await page.waitForTimeout(4);
    }

    // Hold the first pick unresolved while every pointer move reaches the
    // chart. Coalescing should leave that request as the only worker post.
    await expect
      .poll(async () => {
        const probe = await readPerfProbe(page);
        return probe.workerPosts.filter((post) => post.type === "pick").length;
      })
      .toBe(1);
  } finally {
    await page.evaluate(() => {
      const win = window as Window & {
        __releaseKvickPerfProbePicks?: () => void;
      };
      win.__releaseKvickPerfProbePicks?.();
    });
  }

  await expect
    .poll(async () => {
      const probe = await readPerfProbe(page);
      return {
        pending: probe.pendingRequestIds.length,
        posts: probe.workerPosts.filter((post) => post.type === "pick").length,
        responses: probe.workerResponses.filter(
          (response) => response.type === "pick",
        ).length,
      };
    })
    .toEqual({ pending: 0, posts: 2, responses: 2 });

  const hoverProbe = await readPerfProbe(page);
  const hoverPickCount = hoverProbe.workerPosts.filter((post) => post.type === "pick").length;
  const hoverDiagnostic = JSON.stringify({
    summary: summarizeProbe(hoverProbe),
    posts: hoverProbe.workerPosts,
    responses: hoverProbe.workerResponses,
  });
  expect(hoverPickCount).toBe(2);
  expect(
    hoverProbe.workerPosts.some((post) => post.type === "setRenderInput"),
    hoverDiagnostic,
  ).toBe(false);
  expect(
    hoverProbe.workerPosts.some((post) => post.type === "render"),
    hoverDiagnostic,
  ).toBe(false);
  expect(maxLongTaskMs(hoverProbe.longTasks), hoverDiagnostic).toBeLessThan(
    MAX_INTERACTION_LONG_TASK_MS,
  );

  for (let index = 0; index < 12; index += 1) {
    await page.getByRole("button", { name: "Pan forward" }).click();
  }
  await expect(page.getByText("Pan selected axis forward: applied")).toBeVisible();
  await expectRendererReady(page);
  await waitForWorkerQuiet(page);
  await resetPerfProbe(page);
  for (let index = 0; index < 40; index += 1) {
    await page.mouse.move(
      mainPlot!.x + mainPlot!.width * (0.2 + index * 0.015),
      mainPlot!.y + mainPlot!.height * 0.52,
    );
    await page.waitForTimeout(4);
  }
  await waitForPickResponses(page);
  const blankHoverProbe = await readPerfProbe(page);
  const blankPickResponses = blankHoverProbe.workerResponses.filter(
    (response) => response.type === "pick" && response.mode === "x",
  );
  const blankHoverDiagnostic = JSON.stringify({
    summary: summarizeProbe(blankHoverProbe),
    posts: blankHoverProbe.workerPosts,
    responses: blankHoverProbe.workerResponses,
  });
  expect(blankPickResponses.length, blankHoverDiagnostic).toBeGreaterThan(0);
  expect(maxResponseDuration(blankPickResponses), blankHoverDiagnostic).toBeLessThan(
    MAX_PICK_RESPONSE_MS,
  );
  expect(
    blankHoverProbe.workerPosts.some((post) => post.type === "setRenderInput"),
    blankHoverDiagnostic,
  ).toBe(false);
  expect(
    blankHoverProbe.workerPosts.some((post) => post.type === "render"),
    blankHoverDiagnostic,
  ).toBe(false);
  expect(maxLongTaskMs(blankHoverProbe.longTasks), blankHoverDiagnostic).toBeLessThan(
    MAX_INTERACTION_LONG_TASK_MS,
  );

  await page.getByRole("button", { name: "Reset axis" }).click();
  await expect(page.getByText("Reset axis domain: applied")).toBeVisible();
  await expectRendererReady(page);

  await page.getByLabel("Hover mode").click();
  await page.getByRole("option", { name: "Nearest" }).click();
  await waitForWorkerQuiet(page);
  await resetPerfProbe(page);
  for (let index = 0; index < 60; index += 1) {
    await page.mouse.move(
      mainPlot!.x + mainPlot!.width * (0.15 + index * 0.01),
      mainPlot!.y + mainPlot!.height * 0.46,
    );
    await page.waitForTimeout(4);
  }
  await waitForPickResponses(page);
  const nearestHoverProbe = await readPerfProbe(page);
  const nearestPickResponses = nearestHoverProbe.workerResponses.filter(
    (response) => response.type === "pick" && response.mode === "nearest",
  );
  expect(nearestPickResponses.length).toBeGreaterThan(0);
  expect(maxResponseDuration(nearestPickResponses)).toBeLessThan(MAX_PICK_RESPONSE_MS);
  expect(nearestHoverProbe.workerPosts.some((post) => post.type === "setRenderInput")).toBe(false);
  expect(nearestHoverProbe.workerPosts.some((post) => post.type === "render")).toBe(false);
  expect(maxLongTaskMs(nearestHoverProbe.longTasks)).toBeLessThan(MAX_INTERACTION_LONG_TASK_MS);

  await resetPerfProbe(page);
  await page.mouse.down();
  await page.mouse.move(
    mainPlot!.x + mainPlot!.width * 0.56,
    mainPlot!.y + mainPlot!.height * 0.58,
    { steps: 6 },
  );
  await waitForPanPreviewPost(page);
  expect(await canvasTransform(page)).toBe("none");
  await page.mouse.up();
  await waitForCurrentWorkerRequests(page);
  await page.waitForTimeout(250);
  const panProbe = await readPerfProbe(page);
  expect(
    panProbe.workerPosts.some(
      (post) =>
        post.type === "axisDomainProposal" && post.mode === "xy" && post.preview === true,
    ),
  ).toBe(true);
  expect(panProbe.workerPosts.some((post) => post.type === "previewPanToPixels")).toBe(false);
  expect(
    panProbe.workerPosts.some(
      (post) =>
        post.type === "axisDomainProposal" && post.mode === "xy" && post.preview === false,
    ),
  ).toBe(true);
  const panRenderInputCount = panProbe.workerPosts.filter(
    (post) => post.type === "setRenderInput",
  ).length;
  expect(panRenderInputCount).toBeLessThanOrEqual(2);
  expect(maxTransferredBytes(panProbe.workerPosts)).toBe(0);

  await page.goto("about:blank");
  await page.close();
});

test("large data pan uses domain preview and reports committed costs", async ({ page }, testInfo) => {
  test.setTimeout(PAN_SAMPLE_COUNT > DEFAULT_LARGE_SAMPLE_COUNT ? 180_000 : 75_000);
  await installPerfProbe(page);
  await page.goto("/");
  await expectRendererReady(page);
  const applyProbe = await applyDemoSampleCount(page, PAN_SAMPLE_COUNT);
  expect(maxTransferredBytes(applyProbe.workerPosts)).toBeGreaterThan(0);

  await page.getByRole("tab", { name: "State" }).click();
  const mainPlot = await page.locator(".plot-area").first().boundingBox();
  expect(mainPlot).not.toBeNull();
  await waitForWorkerQuiet(page);

  const coldPan = await measurePanGesture(page, mainPlot!, {
    endX: 0.62,
    endY: 0.58,
    startX: 0.42,
    startY: 0.52,
    steps: 8,
  });
  await waitForWorkerQuiet(page);
  const warmPan = await measurePanGesture(page, mainPlot!, {
    endX: 0.64,
    endY: 0.56,
    startX: 0.44,
    startY: 0.5,
    steps: 8,
  });

  await testInfo.attach("large-data-pan-metrics.json", {
    body: JSON.stringify(
      {
        sampleCount: PAN_SAMPLE_COUNT,
        numericValueCount: PAN_SAMPLE_COUNT * 4,
        apply: summarizeProbe(applyProbe),
        coldPan: summarizePanMeasurement(coldPan),
        warmPan: summarizePanMeasurement(warmPan),
        frame: await frameDataset(page),
      },
      null,
      2,
    ),
    contentType: "application/json",
  });

  expectPanMeasurement(coldPan);
  expectPanMeasurement(warmPan);

  await page.goto("about:blank");
  await page.close();
});

// Dense zoom/pan regression cases live in tests/replay/cases.

async function installPerfProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as Window & {
      __kvickPerfProbe?: {
        longTasks: LongTaskSample[];
        workerPosts: WorkerPostSample[];
        workerResponses: WorkerResponseSample[];
        pendingRequestIds: number[];
      };
      __kvickPerfProbePendingIds?: Set<number>;
      __kvickPerfProbeHoldPicks?: boolean;
      __kvickPerfProbeHeldPickPosts?: Array<() => void>;
      __kvickPerfProbeResetTime?: number;
      __releaseKvickPerfProbePicks?: () => void;
      __resetKvickPerfProbe?: () => void;
    };
    win.__kvickPerfProbePendingIds = new Set();
    win.__kvickPerfProbeResetTime = performance.now();
    win.__kvickPerfProbe = {
      longTasks: [],
      workerPosts: [],
      workerResponses: [],
      pendingRequestIds: [],
    };
    win.__kvickPerfProbeHeldPickPosts = [];
    win.__releaseKvickPerfProbePicks = () => {
      win.__kvickPerfProbeHoldPicks = false;
      const heldPosts = win.__kvickPerfProbeHeldPickPosts?.splice(0) ?? [];
      for (const post of heldPosts) {
        post();
      }
    };
    win.__resetKvickPerfProbe = () => {
      win.__kvickPerfProbeResetTime = performance.now();
      win.__kvickPerfProbe = {
        longTasks: [],
        workerPosts: [],
        workerResponses: [],
        pendingRequestIds: [...(win.__kvickPerfProbePendingIds ?? [])],
      };
    };

    if ("PerformanceObserver" in window) {
      try {
        new PerformanceObserver((list) => {
          const resetTime = win.__kvickPerfProbeResetTime ?? 0;
          win.__kvickPerfProbe?.longTasks.push(
            ...list
              .getEntries()
              .filter((entry) => entry.startTime >= resetTime)
              .map((entry) => ({
                startTime: entry.startTime,
                duration: entry.duration,
              })),
          );
        }).observe({ type: "longtask", buffered: true });
      } catch {
        // Long Task entries are unavailable in some browser/test environments.
      }
    }

    const OriginalWorker = window.Worker;
    window.Worker = class InstrumentedWorker extends OriginalWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        const pending = new Map<
          number,
          {
            readonly type: string | undefined;
            readonly mode: string | undefined;
            readonly preview: boolean | undefined;
            readonly time: number;
          }
        >();
        const originalPostMessage = this.postMessage.bind(this);
        this.postMessage = (message: unknown, transfer?: Transferable[]) => {
          const messageType = workerMessageType(message);
          const messageId = workerMessageId(message);
          const messageMode = workerMessageMode(message);
          const time = performance.now();
          win.__kvickPerfProbe?.workerPosts.push({
            id: messageId,
            type: messageType,
            mode: messageMode,
            preview: workerMessagePreview(message),
            bytes: transferredBytes(transfer),
            transferCount: transfer?.length ?? 0,
            time,
          });
          if (messageId !== undefined && messageId > 0) {
            pending.set(messageId, {
              type: messageType,
              mode: messageMode,
              preview: workerMessagePreview(message),
              time,
            });
            win.__kvickPerfProbePendingIds?.add(messageId);
            syncPendingRequestIds();
          }
          const postMessage = () => originalPostMessage(message, transfer ?? []);
          if (messageType === "pick" && win.__kvickPerfProbeHoldPicks) {
            win.__kvickPerfProbeHeldPickPosts?.push(postMessage);
            return undefined;
          }
          return postMessage();
        };
        this.addEventListener("message", (event: MessageEvent<unknown>) => {
          const data = event.data;
          const responseId =
            data && typeof data === "object" && "id" in data
              ? Number((data as { readonly id?: unknown }).id)
              : undefined;
          if (responseId === undefined || !Number.isFinite(responseId)) {
            return;
          }
          const request = pending.get(responseId);
          if (!request) {
            return;
          }
          pending.delete(responseId);
          win.__kvickPerfProbePendingIds?.delete(responseId);
          win.__kvickPerfProbe?.workerResponses.push({
            id: responseId,
            type: request.type,
            mode: request.mode,
            preview: request.preview,
            duration: performance.now() - request.time,
            handledMs: workerResponseHandledMs(data),
            time: performance.now(),
            stats: workerResponseStats(data),
          });
          syncPendingRequestIds();
        });
      }
    };

    function syncPendingRequestIds(): void {
      if (!win.__kvickPerfProbe || !win.__kvickPerfProbePendingIds) {
        return;
      }
      win.__kvickPerfProbe.pendingRequestIds = [...win.__kvickPerfProbePendingIds];
    }

    function workerMessageId(message: unknown): number | undefined {
      if (!message || typeof message !== "object" || !("id" in message)) {
        return undefined;
      }
      const id = Number((message as { readonly id?: unknown }).id);
      return Number.isFinite(id) ? id : undefined;
    }

    function workerMessageType(message: unknown): string | undefined {
      return message && typeof message === "object" && "type" in message
        ? String((message as { readonly type?: unknown }).type)
        : undefined;
    }

    function workerMessageMode(message: unknown): string | undefined {
      const payload = workerMessagePayload(message);
      return payload && typeof payload === "object" && "mode" in payload
        ? String((payload as { readonly mode?: unknown }).mode)
        : undefined;
    }

    function workerMessagePreview(message: unknown): boolean | undefined {
      const payload = workerMessagePayload(message);
      return payload && typeof payload === "object" && "preview" in payload
        ? Boolean((payload as { readonly preview?: unknown }).preview)
        : undefined;
    }

    function workerMessagePayload(message: unknown): unknown {
      if (!message || typeof message !== "object" || !("payload" in message)) {
        return undefined;
      }
      return (message as { readonly payload?: unknown }).payload;
    }

    function workerResponseStats(message: unknown): unknown {
      if (!message || typeof message !== "object" || !("result" in message)) {
        return undefined;
      }
      const result = (message as { readonly result?: unknown }).result;
      if (!result || typeof result !== "object" || !("status" in result)) {
        return undefined;
      }
      if ((result as { readonly status?: unknown }).status !== "ok") {
        return undefined;
      }
      const value = (result as { readonly value?: unknown }).value;
      if (!value || typeof value !== "object" || !("stats" in value)) {
        return undefined;
      }
      return (value as { readonly stats?: unknown }).stats;
    }

    function workerResponseHandledMs(message: unknown): number | undefined {
      if (!message || typeof message !== "object" || !("handledMs" in message)) {
        return undefined;
      }
      const handledMs = Number((message as { readonly handledMs?: unknown }).handledMs);
      return Number.isFinite(handledMs) ? handledMs : undefined;
    }

    function transferredBytes(transfer: readonly Transferable[] | undefined): number {
      if (!transfer) {
        return 0;
      }
      let bytes = 0;
      for (const item of transfer) {
        if (item instanceof ArrayBuffer) {
          bytes += item.byteLength;
        }
      }
      return bytes;
    }
  });
}

async function resetPerfProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as Window & { __resetKvickPerfProbe?: () => void };
    win.__resetKvickPerfProbe?.();
  });
}

async function applyDemoSampleCount(
  page: Page,
  sampleCount: number,
): Promise<PerfProbeSnapshot> {
  await page.getByRole("tab", { name: "Data" }).click();
  await page.getByLabel("Sample count").fill(String(sampleCount));
  await resetPerfProbe(page);
  await page.getByRole("button", { name: "Apply data size" }).click();
  await expect(page.getByText("Set sample count: applied")).toBeVisible();
  await expectRendererReady(page);
  await expect(page.locator(".chart-root")).toHaveAttribute("data-frame-rendered", "true");
  await expectFrameLineSegments(page);
  return await readPerfProbe(page);
}

async function measurePanGesture(
  page: Page,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  gesture: {
    readonly endX: number;
    readonly endY: number;
    readonly startX: number;
    readonly startY: number;
    readonly steps: number;
  },
): Promise<PanGestureMeasurement> {
  await resetPerfProbe(page);
  await page.mouse.move(
    rect.x + rect.width * gesture.startX,
    rect.y + rect.height * gesture.startY,
  );
  await page.mouse.down();
  await page.mouse.move(
    rect.x + rect.width * gesture.endX,
    rect.y + rect.height * gesture.endY,
    { steps: gesture.steps },
  );
  await waitForPanPreviewPost(page);
  expect(await canvasTransform(page)).toBe("none");
  await page.mouse.up();
  await waitForCurrentWorkerRequests(page);
  await page.waitForTimeout(250);
  return {
    probe: await readPerfProbe(page),
  };
}

async function readPerfProbe(page: Page): Promise<PerfProbeSnapshot> {
  return page.evaluate(() => {
    const win = window as Window & { __kvickPerfProbe?: PerfProbeSnapshot };
    return (
      win.__kvickPerfProbe ?? {
        longTasks: [],
        workerPosts: [],
        workerResponses: [],
        pendingRequestIds: [],
      }
    );
  });
}

async function waitForCurrentWorkerRequests(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const probe = await readPerfProbe(page);
        return probe.pendingRequestIds.length;
      },
      { timeout: 10_000 },
    )
    .toBe(0);
}

async function waitForPanPreviewPost(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const probe = await readPerfProbe(page);
        return probe.workerPosts.filter(
          (post) => post.type === "axisDomainProposal" && post.preview === true,
        ).length;
      },
      { timeout: 5_000 },
    )
    .toBeGreaterThan(0);
}

async function canvasTransform(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    return canvas instanceof HTMLElement
      ? window.getComputedStyle(canvas).transform
      : "missing";
  });
}

async function waitForWorkerQuiet(page: Page): Promise<void> {
  const deadline = Date.now() + 20_000;
  let quietWindows = 0;
  let lastProbe: PerfProbeSnapshot | undefined;
  while (Date.now() < deadline) {
    await resetPerfProbe(page);
    await page.waitForTimeout(500);
    const probe = await readPerfProbe(page);
    lastProbe = probe;
    if (
      probe.workerPosts.length === 0 &&
      probe.workerResponses.length === 0 &&
      probe.pendingRequestIds.length === 0 &&
      probe.longTasks.length === 0
    ) {
      quietWindows += 1;
      if (quietWindows >= 2) {
        return;
      }
      continue;
    }
    quietWindows = 0;
  }
  await resetPerfProbe(page);
  throw new Error(
    `Timed out waiting for worker quiet: ${JSON.stringify(
      lastProbe ? summarizeProbe(lastProbe) : undefined,
    )}`,
  );
}

async function waitForPickResponses(page: Page): Promise<void> {
  const deadline = Date.now() + 10_000;
  let lastStatus: Awaited<ReturnType<typeof pickResponseStatus>> | undefined;
  while (Date.now() < deadline) {
    lastStatus = await pickResponseStatus(page);
    if (
      lastStatus.pickPostIds.length > 0 &&
      lastStatus.pickPostIds.every((id) => lastStatus!.pickResponseIds.includes(id))
    ) {
      return;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`Timed out waiting for pick responses: ${JSON.stringify(lastStatus)}`);
}

async function pickResponseStatus(page: Page): Promise<{
  readonly pickPostIds: readonly number[];
  readonly pickResponseIds: readonly number[];
}> {
  return page.evaluate(() => {
    const win = window as Window & { __kvickPerfProbe?: PerfProbeSnapshot };
    const probe = win.__kvickPerfProbe ?? {
      longTasks: [],
      workerPosts: [],
      workerResponses: [],
      pendingRequestIds: [],
    };
    return {
      pickPostIds: probe.workerPosts
        .filter((post) => post.type === "pick" && post.id !== undefined)
        .map((post) => post.id as number),
      pickResponseIds: probe.workerResponses
        .filter((response) => response.type === "pick")
        .map((response) => response.id),
    };
  });
}

async function expectRendererReady(page: Page): Promise<void> {
  await expect
    .poll(
      () => rendererStatus(page),
      { timeout: 20_000 },
    )
    .toEqual({
      core: "ready",
      surface: "ready",
      render: "rendered",
      error: null,
    });
}

async function rendererStatus(page: Page): Promise<{
  readonly core: string | undefined;
  readonly surface: string | undefined;
  readonly render: string | undefined;
  readonly error: string | null | undefined;
}> {
  try {
    return await page.evaluate(() => {
      const root = document.querySelector(".chart-root");
      return {
        core: root?.getAttribute("data-core-status"),
        surface: root?.getAttribute("data-surface-status"),
        render: root?.getAttribute("data-render-status"),
        error: root?.getAttribute("data-status-error"),
      };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      message.includes("Execution context was destroyed") ||
      message.includes("Cannot find context with specified id")
    ) {
      return { core: undefined, surface: undefined, render: undefined, error: "navigating" };
    }
    throw error;
  }
}

async function frameDataset(page: Page): Promise<Record<string, string | undefined>> {
  return page.evaluate(() => {
    const root = document.querySelector(".chart-root");
    if (!(root instanceof HTMLElement)) {
      return {};
    }
    return {
      path: root.dataset.framePath,
      renderMs: root.dataset.frameRenderMs,
      rendererTotalMs: root.dataset.frameRendererTotalMs,
      sceneBuildMs: root.dataset.frameSceneBuildMs,
      lineSegments: root.dataset.frameLineSegments,
      rawPoints: root.dataset.frameRawPoints,
    };
  });
}

async function expectFrameLineSegments(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const root = document.querySelector(".chart-root");
          return Number(root instanceof HTMLElement ? root.dataset.frameLineSegments : "0");
        }),
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
}

function summarizeProbe(probe: PerfProbeSnapshot) {
  return {
    workerPostCount: probe.workerPosts.length,
    workerResponseCount: probe.workerResponses.length,
    pendingRequestCount: probe.pendingRequestIds.length,
    maxTransferredBytes: maxTransferredBytes(probe.workerPosts),
    maxResponseMs: maxResponseDuration(probe.workerResponses),
    longTaskCount: probe.longTasks.length,
    maxLongTaskMs: maxLongTaskMs(probe.longTasks),
  };
}

function summarizePanProbe(probe: PerfProbeSnapshot) {
  const commits = panCommittedResponses(probe);
  return {
    ...summarizeProbe(probe),
    previewPostCount: probe.workerPosts.filter(
      (post) => post.type === "axisDomainProposal" && post.preview === true,
    ).length,
    commitPostCount: probe.workerPosts.filter(
      (post) => post.type === "axisDomainProposal" && post.preview === false,
    ).length,
    renderPostCount: probe.workerPosts.filter((post) => post.type === "render").length,
    setRenderInputPostCount: probe.workerPosts.filter((post) => post.type === "setRenderInput")
      .length,
    maxCommittedHandledMs: maxHandledDuration(commits),
    maxCommittedResponseMs: maxResponseDuration(commits),
    maxTransferredBytes: maxTransferredBytes(probe.workerPosts),
  };
}

function summarizePanMeasurement(measurement: PanGestureMeasurement) {
  return {
    ...summarizePanProbe(measurement.probe),
  };
}

function maxTransferredBytes(posts: readonly WorkerPostSample[]): number {
  return Math.max(0, ...posts.map((post) => post.bytes));
}

function maxLongTaskMs(tasks: readonly LongTaskSample[]): number {
  return Math.max(0, ...tasks.map((task) => task.duration));
}

function interactionWorkerResponses(probe: PerfProbeSnapshot): readonly WorkerResponseSample[] {
  return probe.workerResponses.filter(
    (response) =>
      response.type === "axisDomainProposal" ||
      response.type === "setRenderInput" ||
      response.type === "render",
  );
}

function panPreviewResponses(probe: PerfProbeSnapshot): readonly WorkerResponseSample[] {
  return probe.workerResponses.filter(
    (response) =>
      response.type === "axisDomainProposal" &&
      response.mode === "xy" &&
      response.preview === true,
  );
}

function panCommittedResponses(probe: PerfProbeSnapshot): readonly WorkerResponseSample[] {
  return probe.workerResponses.filter(
    (response) =>
      (response.type === "axisDomainProposal" &&
        response.mode === "xy" &&
        response.preview === false) ||
      response.type === "setRenderInput" ||
      response.type === "render",
  );
}

function expectPanMeasurement(measurement: PanGestureMeasurement): void {
  const probe = measurement.probe;
  const diagnostic = panDiagnostic(probe);
  expect(
    probe.workerPosts.some(
      (post) =>
        post.type === "axisDomainProposal" && post.mode === "xy" && post.preview === true,
    ),
    diagnostic,
  ).toBe(true);
  expect(
    probe.workerPosts.some((post) => post.type === "previewPanToPixels"),
    diagnostic,
  ).toBe(false);
  expect(panPreviewResponses(probe).length, diagnostic).toBeGreaterThan(0);
  expect(maxHandledDuration(panPreviewResponses(probe)), diagnostic).toBeLessThan(
    MAX_PREVIEW_WORKER_HANDLED_MS,
  );
  expect(
    probe.workerPosts.some(
      (post) =>
        post.type === "axisDomainProposal" && post.mode === "xy" && post.preview === false,
    ),
    diagnostic,
  ).toBe(true);
  expect(maxTransferredBytes(probe.workerPosts), diagnostic).toBe(0);
  expect(maxLongTaskMs(probe.longTasks), diagnostic).toBeLessThan(MAX_INTERACTION_LONG_TASK_MS);
  expect(maxHandledDuration(panCommittedResponses(probe)), diagnostic).toBeLessThan(
    MAX_PAN_COMMIT_WORKER_HANDLED_MS,
  );
}

function panDiagnostic(probe: PerfProbeSnapshot): string {
  return JSON.stringify({
    summary: summarizePanProbe(probe),
    posts: probe.workerPosts,
    responses: probe.workerResponses,
  });
}

function expectInteractionWorkerPerf(
  probe: PerfProbeSnapshot,
  responses: readonly WorkerResponseSample[],
): void {
  const diagnostic = JSON.stringify({
    posts: probe.workerPosts,
    responses: probe.workerResponses,
  });
  const previewResponses = responses.filter(
    (response) => response.type === "axisDomainProposal" && response.preview === true,
  );
  const committedResponses = responses.filter(
    (response) => !(response.type === "axisDomainProposal" && response.preview === true),
  );
  expect(maxHandledDuration(previewResponses), diagnostic).toBeLessThan(
    MAX_PREVIEW_WORKER_HANDLED_MS,
  );
  expect(maxHandledDuration(committedResponses), diagnostic).toBeLessThan(
    MAX_INTERACTION_WORKER_HANDLED_MS,
  );
}

function maxResponseDuration(responses: readonly WorkerResponseSample[]): number {
  return Math.max(0, ...responses.map((response) => response.duration));
}

function maxHandledDuration(responses: readonly WorkerResponseSample[]): number {
  return Math.max(0, ...responses.map((response) => response.handledMs ?? response.duration));
}

function envInteger(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : fallback;
}

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
