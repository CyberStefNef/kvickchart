import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

import {
  nullableNumericField,
  normalizeChartData,
  rangeField,
  residentNumericField,
  type NormalizedDataField,
  type RendererInput,
  type RendererPickRequest,
} from "@kvickchart/core";
import {
  createWorkerWasmRendererBridge,
  createWasmRendererBridge,
  type WasmKvickChart,
  type WasmRendererBridgeOptions,
  type WasmRendererWorkerLike,
} from "../src/index";
import { yieldToRendererInput } from "../src/yield.ts";

const originalOffscreenCanvas = globalThis.OffscreenCanvas;

class FakeOffscreenCanvas {}

type RendererWorkerRequest = {
  readonly id: number;
  readonly type: string;
  readonly payload?: unknown;
  readonly revision?: number;
};

class FakeRendererWorker implements WasmRendererWorkerLike {
  onmessage: Worker["onmessage"] = null;
  onerror: Worker["onerror"] = null;
  readonly messages: Array<{
    readonly message: unknown;
    readonly transfer?: readonly Transferable[] | StructuredSerializeOptions;
  }> = [];
  terminated = false;

  postMessage(
    message: unknown,
    transfer?: readonly Transferable[] | StructuredSerializeOptions,
  ): void {
    this.messages.push({ message, transfer });
  }

  terminate(): void {
    this.terminated = true;
  }

  respond(id: number, result: unknown): void {
    this.onmessage?.call(
      this as unknown as Worker,
      {
        data: { id, result },
      } as MessageEvent,
    );
  }
}

const last = (values: readonly number[]) => values[values.length - 1]!;

describe("WASM renderer bridge", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "OffscreenCanvas", {
      configurable: true,
      value: FakeOffscreenCanvas,
    });
  });

  afterEach(() => {
    if (originalOffscreenCanvas) {
      Object.defineProperty(globalThis, "OffscreenCanvas", {
        configurable: true,
        value: originalOffscreenCanvas,
      });
    } else {
      Reflect.deleteProperty(globalThis, "OffscreenCanvas");
    }
  });

  test("frames report the actual worker-owned bitmap size after native rendering", async () => {
    const target = surface();
    const chart = nativeChart({ render: () => {
      target.canvas.width = 800;
      target.canvas.height = 600;
    } });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(target);
    await expect(bridge.render()).resolves.toMatchObject({
      status: "ok", value: { surface: { pixelWidth: 800, pixelHeight: 600 } },
    });
    bridge.destroy();
  });

  test("axis hover after release survives a coalesced GPU frame and newer feedback wins", async () => {
    const states: unknown[] = [];
    let frames = 0;
    const preparations: (boolean | undefined)[] = [];
    const chart = nativeChart({
      native_set_axis_navigation: state => { states.push(state); return true; },
      prepare_native_scene_step: (previewOnly) => { preparations.push(previewOnly); return 0; },
      render: () => { frames++; },
      last_frame_stats: () => ({ renderer: {presented: frames >= 2, path: frames < 2 ? "native-axis-preview-coalesced" : "native-axis-preview"} }),
    });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize({ canvas: new OffscreenCanvas(300, 150), width: 300, height: 150, devicePixelRatio: 1 });
    const target = { paneId: "main", axisId: "timeAxis", state: "hover" as const };
    expect((await bridge.setAxisNavigation!(target)).status).toBe("ok");
    expect(frames).toBe(2);
    expect(preparations.every((previewOnly) => previewOnly === true)).toBe(true);
    frames = 0;
    const pending = bridge.setAxisNavigation!(target);
    const cleared = bridge.setAxisNavigation!(null);
    await Promise.all([pending, cleared]);
    expect(states[states.length - 1]).toBeNull();
    expect(frames).toBe(2);
    bridge.destroy();
  });

  test("axis feedback repaints resident geometry without reinstalling chart input", async () => {
    const states: unknown[] = [];
    let installs = 0, frames = 0;
    const chart = nativeChart({
      set_render_input: () => { installs++; },
      native_set_axis_navigation: state => { states.push(state); return installs > 0; },
      render: () => { frames++; },
    });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    const target = { paneId: "main", axisId: "timeAxis", state: "hover" as const };
    await bridge.setAxisNavigation!(target);
    await bridge.initialize({ canvas: new OffscreenCanvas(300, 150), width: 300, height: 150, devicePixelRatio: 1 });
    await bridge.setRenderInput(rendererInput());
    const before = installs;
    await bridge.setAxisNavigation!({ ...target, state: "active" });
    await bridge.setAxisNavigation!(null);
    expect(states).toEqual([target, { ...target, state: "active" }, null]);
    expect(installs).toBe(before);
    expect(frames).toBe(2);
    bridge.destroy();
  });

  test("source disposal rejects pending loads and cannot resurrect a worker", async () => {
    const worker = new FakeRendererWorker();
    const createWorker = vi.fn(() => worker);
    const bridge = createWorkerWasmRendererBridge({
      createWorker,
      retainSource: true,
    });
    const pending = bridge.loadStream({
      id: "source",
      url: "https://fixture.test",
    });
    bridge.disposeSource();
    expect((await pending).status).toBe("error");
    expect(worker.terminated).toBe(true);
    expect((await bridge.loadStream({ id: "other", url: "https://fixture.test" })).status).toBe(
      "error",
    );
    expect(createWorker).toHaveBeenCalledOnce();
  });

  test("worker failure settles queued updates and rejects later requests", async () => {
    const worker = new FakeRendererWorker();
    const createWorker = vi.fn(() => worker);
    const bridge = createWorkerWasmRendererBridge({ createWorker });
    const initialization = bridge.initialize(surface());
    worker.respond(1, { status: "ok", value: undefined });
    await initialization;
    const input = rendererInput();
    const results: unknown[] = [];
    const requests = [
      bridge.setRenderInput(input),
      bridge.setRenderInput({ ...input, axisDomains: {} }),
      bridge.render(),
    ].map((request) =>
      request.then((result) => {
        results.push(result);
      }),
    );
    worker.onerror?.call(worker as unknown as Worker, { message: "worker crashed" } as ErrorEvent);
    try {
      await vi.waitFor(() => expect(results).toHaveLength(3));
      expect(results).toEqual(Array(3).fill(expect.objectContaining({ status: "error" })));
      const messagesAfterFailure = worker.messages.length;
      const later = await Promise.all([
        bridge.render(),
        bridge.setRenderInput(input),
        bridge.loadStream({ id: "source", url: "https://fixture.test" }),
        bridge.initialize(surface()),
      ]);
      expect(later.every((result) => result.status === "error")).toBe(true);
      expect(worker.messages).toHaveLength(messagesAfterFailure);
      expect(worker.terminated).toBe(true);
      expect(createWorker).toHaveBeenCalledOnce();
    } finally {
      bridge.disposeSource();
      await Promise.all(requests);
    }
  });

  test("a crashed engine is replaced by the next initialize, but the source of a stream is lost", async () => {
    for (const retainSource of [false, true]) {
      const workers: FakeRendererWorker[] = [];
      const bridge = createWorkerWasmRendererBridge({
        retainSource,
        createWorker: () => {
          workers.push(new FakeRendererWorker());
          return workers[workers.length - 1]!;
        },
      });
      const initialization = bridge.initialize(surface());
      workers[0]!.respond(1, { status: "ok", value: undefined });
      await initialization;
      const pick = bridge.pick({ x: 1, y: 1 });
      workers[0]!.onmessage?.call(workers[0] as unknown as Worker, {
        data: { type: "crashed", message: "unreachable" },
      } as MessageEvent);
      expect(await pick).toMatchObject({ status: "error", error: { code: "renderer_crashed" } });
      expect(workers[0]!.terminated).toBe(true);
      expect(await bridge.render()).toMatchObject({ status: "error" });
      const again = bridge.initialize(surface());
      if (retainSource) {
        expect(await again).toMatchObject({ error: { code: "renderer_crashed" } });
        expect(workers).toHaveLength(1);
      } else {
        expect(workers).toHaveLength(2);
        workers[1]!.respond((workers[1]!.messages[0]!.message as RendererWorkerRequest).id, { status: "ok", value: undefined });
        expect((await again).status).toBe("ok");
      }
    }
  });

  test("appends that arrive between two frames send only the values that are missing", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
    const answer = async (result: Promise<unknown>) => {
      await flushPromises();
      worker.respond((worker.messages[worker.messages.length - 1]!.message as RendererWorkerRequest).id, { status: "ok", value: undefined });
      return result;
    };
    await answer(bridge.initialize(surface()));
    const input = rendererInput();
    const history = { length: 0 };
    const field = (revision: number, chunks: Float64Array[], change: object) => ({
      kind: "numeric", chunks, history, revision, change,
      length: chunks.reduce((sum, chunk) => sum + chunk.length, 0),
    });
    const withField = (revision: number, value: object) => ({
      ...input,
      data: { ...input.data, revision, fields: new Map([["v", value]]) },
    }) as unknown as RendererInput;
    await answer(bridge.setRenderInput(withField(1, field(1, [Float64Array.of(1, 2)], { kind: "replace" }))));
    // The renderer never sees revision 2.
    await answer(bridge.setRenderInput(withField(3, field(3, [Float64Array.of(1, 2, 3), Float64Array.of(4)], {
      kind: "append", baseRevision: 2, chunks: [Float64Array.of(4)],
    }))));
    const sent = worker.messages[worker.messages.length - 1]!.message as { payload: { data: { fields: Map<string, any> } } };
    expect(sent.payload.data.fields.get("v")).toMatchObject({
      sync: "append", baseRevision: 1, length: 4, chunks: [Float64Array.of(3), Float64Array.of(4)],
    });
  });

  test("a renderer that kept its stream starts the next chart without the last one's input", async () => {
    const inputs: unknown[] = [];
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => nativeChart({ set_render_input: (input) => void inputs.push(input) }),
      }),
    });
    await bridge.initialize(surface());
    await bridge.setRenderInput(rendererInput());
    expect(inputs).toHaveLength(1);
    bridge.destroy();
    expect((await bridge.initialize(surface())).status).toBe("ok");
    expect(inputs).toHaveLength(1);
  });

  test("a worker that the browser refuses to start ends in an error", async () => {
    const createWorker = vi.fn(() => {
      throw new DOMException("Blocked by policy", "SecurityError");
    });
    const bridge = createWorkerWasmRendererBridge({ createWorker });
    expect(await bridge.initialize(surface())).toMatchObject({
      status: "error",
      error: { message: expect.stringContaining("Content-Security-Policy") },
    });
    expect((await bridge.setRenderInput(rendererInput())).status).toBe("error");
    expect(createWorker).toHaveBeenCalledOnce();
  });

  test("a worker script that cannot be loaded names the Vite setting", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
    const initialization = bridge.initialize(surface());
    worker.onerror?.call(worker as unknown as Worker, { type: "error" } as ErrorEvent);
    const message = expect.stringContaining('optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] }');
    expect(await initialization).toMatchObject({ status: "error", error: { message } });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(message);
    consoleError.mockRestore();
  });

  test("a restarted renderer reports data whose buffers were transferred", async () => {
    const workers: FakeRendererWorker[] = [];
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => {
        const worker = new FakeRendererWorker();
        workers.push(worker);
        return worker;
      },
    });
    const base = rendererInput();
    const input: RendererInput = {
      ...base,
      data: normalizeChartData<Record<string, unknown>>({
        definition: base.definition,
        data: {
          time: rangeField({ start: 0, step: 1, length: 3 }),
          temperature: nullableNumericField(
            [{ length: 3, presence: "all", values: new Float64Array([1, 2, 3]) }],
            { transferOwnership: true },
          ),
          pressure: new Float64Array([4, 5, 6]),
        },
      }),
    };
    await bridge.setRenderInput(input);
    const first = bridge.initialize(surface());
    workers[0]!.respond(1, { status: "ok", value: undefined });
    await vi.waitFor(() => expect(workers[0]!.messages).toHaveLength(2));
    const sent = workers[0]!.messages[1]!;
    structuredClone(sent.message, { transfer: sent.transfer as Transferable[] });
    workers[0]!.respond(2, { status: "ok", value: undefined });
    expect((await first).status).toBe("ok");

    bridge.destroy();
    await bridge.setRenderInput(input);
    const second = bridge.initialize(surface());
    workers[1]!.respond(3, { status: "ok", value: undefined });
    expect(await second).toMatchObject({
      status: "error",
      error: { message: expect.stringContaining("transferOwnership") },
    });
  });

  test("chart destruction retains its source worker until explicit source disposal", async () => {
    const worker = new FakeRendererWorker();
    const createWorker = vi.fn(() => worker);
    const bridge = createWorkerWasmRendererBridge({
      createWorker,
      retainSource: true,
    });
    const pending = bridge.loadStream({
      id: "source",
      url: "https://fixture.test",
    });
    worker.respond(1, {
      status: "ok",
      value: { metadata: {}, columns: [], pointCount: 0, maxPendingBytes: 12 },
    });
    expect((await pending).status).toBe("ok");
    bridge.destroy();
    expect(worker.terminated).toBe(false);
    expect(
      (worker.messages[worker.messages.length - 1]!.message as RendererWorkerRequest).type,
    ).toBe("destroy");
    bridge.disposeSource();
    expect(worker.terminated).toBe(true);
  });

  test("services picking between scene refinement steps and stops after destruction", async () => {
    const calls: string[] = [];
    const chart = nativeChart({
      prepare_native_scene_step: () => {
        calls.push("step");
        return 1;
      },
      native_pick: () => {
        calls.push("pick");
        return { active: false };
      },
      render: () => calls.push("render"),
      free: () => calls.push("free"),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    await bridge.initialize(surface());
    const rendering = bridge.render();
    await bridge.pick({ x: 100, y: 100 });
    bridge.destroy();
    await expect(rendering).resolves.toEqual({
      status: "ok",
      value: { rendered: false },
    });
    expect(calls.slice(-2)).toEqual(["pick", "free"]);
    expect(calls.slice(0, -2).every((call) => call === "step")).toBe(true);
  });

  test("GPU fence waits release the worker and remain cancellable", async () => {
    const calls: string[] = [];
    const chart = nativeChart({
      prepare_native_scene_step: () => {
        calls.push("wait");
        return 2;
      },
      native_pick: () => {
        calls.push("pick");
        return { active: false };
      },
      free: () => calls.push("free"),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    await bridge.initialize(surface());
    const rendering = bridge.render();
    await bridge.pick({ x: 100, y: 100 });
    bridge.destroy();
    await expect(rendering).resolves.toEqual({
      status: "ok",
      value: { rendered: false },
    });
    expect(calls).toEqual(["wait", "pick", "free"]);
  });

  test("queued older commits cannot replace a newer preview, but external domains can", async () => {
    const calls: unknown[] = [];
    let domain: [number, number] = [0.5, 1.5];
    const chart = nativeChart({
      set_render_input: () => calls.push("install"),
      native_preview_axis_domains: (previews) => calls.push(previews),
      native_axis_domain_proposal: () => ({
        active: true,
        paneId: "main",
        axes: [
          {
            axisId: "timeAxis",
            dimension: "x",
            next: { source: "fixed", domain },
          },
        ],
      }),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    await bridge.initialize(surface());
    const request = {
      type: "wheel" as const,
      basis: { timeAxis: [0, 2] as const },
      x: 330,
      y: 170,
      deltaY: -100,
      mode: "x" as const,
      preview: true,
    };
    await bridge.axisDomainProposal(request);
    domain = [0.75, 1.25];
    await bridge.axisDomainProposal(request);
    const input = rendererInput();
    await bridge.setRenderInput({
      ...input,
      axisDomains: {
        ...input.axisDomains,
        timeAxis: {
          ...input.axisDomains.timeAxis!,
          source: "fixed",
          domain: [0.5, 1.5],
        },
      },
    });
    expect(calls.slice(-2)).toEqual(["install", [{ axisId: "timeAxis", domain: [0.75, 1.25] }]]);
    calls.length = 0;
    await bridge.setRenderInput({
      ...input,
      axisDomains: {
        ...input.axisDomains,
        timeAxis: {
          ...input.axisDomains.timeAxis!,
          source: "fixed",
          domain: [10, 20],
        },
      },
    });
    expect(calls).toEqual(["install"]);
  });

  test("commits accepted resident domains without reinstalling series, but installs changed data", async () => {
    let installs = 0;
    const commits: unknown[] = [];
    const chart = nativeChart({
      set_render_input: () => {
        installs++;
      },
      native_commit_axis_domains: (domains) => {
        commits.push(domains);
      },
      native_axis_domain_proposal: () => ({
        active: true,
        paneId: "main",
        axes: [
          {
            axisId: "timeAxis",
            dimension: "x",
            next: { source: "fixed", domain: [0.5, 1.5] },
          },
        ],
      }),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    await bridge.initialize(surface());
    const input = rendererInput();
    await bridge.setRenderInput(input);
    const pan = {
      type: "pan" as const,
      startX: 330,
      startY: 170,
      x: 300,
      y: 170,
      mode: "x" as const,
      preview: true,
    };
    await bridge.axisDomainProposal(pan);
    const moved = {
      ...input,
      axisDomains: {
        ...input.axisDomains,
        timeAxis: {
          ...input.axisDomains.timeAxis!,
          source: "fixed" as const,
          domain: [0.5, 1.5] as const,
        },
      },
    };
    await bridge.setRenderInput(moved);
    expect(installs).toBe(1);
    expect(commits).toEqual([[{ axisId: "timeAxis", domain: [0.5, 1.5] }]]);
    await bridge.axisDomainProposal(pan);
    await bridge.setRenderInput({ ...moved, data: rendererInput().data });
    expect(installs).toBe(2);
    expect(commits).toHaveLength(1);
  });

  test("warms pan geometry only after input is quiet and cancels warming on destruction", async () => {
    vi.useFakeTimers();
    let warms = 0;
    const chart = nativeChart({
      native_animate_reveal: () => false,
      native_finish_reveal: () => {},
      native_set_axis_navigation: () => false,
      native_idle_step: () => {
        warms++;
        return warms === 2 ? 500 : 0;
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    try {
      await bridge.initialize(surface());
      await bridge.setRenderInput(rendererInput());
      await bridge.render();
      await vi.advanceTimersByTimeAsync(79);
      expect(warms).toBe(0);
      await bridge.axisDomainProposal({
        type: "pan",
        startX: 330,
        startY: 170,
        x: 300,
        y: 170,
        mode: "x",
        preview: true,
      });
      await vi.advanceTimersByTimeAsync(79);
      expect(warms).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(warms).toBe(1);
      await vi.advanceTimersByTimeAsync(4);
      expect(warms).toBe(2);
      // The renderer says when the next step is worth it.
      await vi.advanceTimersByTimeAsync(499);
      expect(warms).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(warms).toBe(3);
      bridge.destroy();
      await vi.advanceTimersByTimeAsync(100);
      expect(warms).toBe(3);
    } finally {
      bridge.destroy();
      vi.useRealTimers();
    }
  });

  test("requires the native renderer binding surface", async () => {
    const chart = {
      render: () => undefined,
    } as unknown as WasmKvickChart;
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    const result = await bridge.initialize(surface());

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error.code).toBe("wasm_load_failed");
      expect(String(result.error.cause)).toContain("prepare_native_scene_step");
    }
  });

  test("worker bridge initializes through a worker and transfers the offscreen surface", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const rendererSurface = surface();

    const initialization = bridge.initialize(rendererSurface);

    expect(worker.messages).toHaveLength(1);
    const request = worker.messages[0]?.message as RendererWorkerRequest;
    expect(request).toMatchObject({
      id: 1,
      type: "initialize",
      payload: {
        width: 800,
        height: 400,
        devicePixelRatio: 1,
      },
    });
    expect((request.payload as { readonly canvas: unknown }).canvas).toBe(rendererSurface.canvas);
    expect(worker.messages[0]?.transfer).toEqual([rendererSurface.canvas]);

    worker.respond(request.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
  });

  test("worker bridge forwards keyboard navigation without column transfers", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await initialization;

    const navigation = bridge.navigatePick({
      paneId: "main",
      current: { seriesId: "temperature", index: 4 },
      direction: "next-x",
      step: 10,
    });
    const request = worker.messages[1];
    expect(request?.message).toMatchObject({
      type: "navigatePick",
      payload: {
        paneId: "main",
        current: { seriesId: "temperature", index: 4 },
        direction: "next-x",
        step: 10,
      },
    });
    expect(request?.transfer).toEqual([]);
    worker.respond((request?.message as RendererWorkerRequest).id, {
      status: "ok",
      value: { active: false },
    });
    await expect(navigation).resolves.toEqual({
      status: "ok",
      value: { active: false },
    });
  });

  test("worker bridge applies the latest queued render input after initialization", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const input = rendererInput();
    const originalTemperature = input.data.fields.get("temperature");

    await expect(bridge.setRenderInput(input)).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(worker.messages).toEqual([]);

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await flushPromises();

    expect(worker.messages).toHaveLength(2);
    const inputRequest = worker.messages[1]?.message as RendererWorkerRequest;
    expect(inputRequest).toMatchObject({
      id: 2,
      type: "setRenderInput",
    });
    const workerInput = inputRequest.payload as RendererInput;
    const workerTemperature = workerInput.data.fields.get("temperature");
    expect(workerTemperature).toMatchObject({
      kind: "numeric",
      length: 3,
    });
    if (workerTemperature?.kind !== "numeric" || originalTemperature?.kind !== "numeric") {
      throw new Error("Expected numeric temperature fields");
    }
    expect(workerTemperature.chunks[0]).not.toBe(originalTemperature.chunks[0]);
    expect(Array.from(workerTemperature.chunks[0] ?? [])).toEqual(
      Array.from(originalTemperature.chunks[0] ?? []),
    );
    expect(worker.messages[1]?.transfer).toHaveLength(3);
    expect(worker.messages[1]?.transfer).toContain(workerTemperature.chunks[0]?.buffer);

    worker.respond(inputRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
  });

  test("worker bridge sends only domains when source input is unchanged", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const input = rendererInput();

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    const firstUpdate = bridge.setRenderInput(input);
    const firstRequest = worker.messages[1]?.message as RendererWorkerRequest;
    const firstInput = firstRequest.payload as RendererInput;
    const firstTemperature = firstInput.data.fields.get("temperature");
    expect(firstTemperature).toMatchObject({ kind: "numeric", length: 3 });
    if (firstTemperature?.kind !== "numeric") {
      throw new Error("Expected first payload to include numeric values");
    }
    expect(firstTemperature.chunks?.[0]).toBeInstanceOf(Float64Array);
    expect(worker.messages[1]?.transfer).toHaveLength(3);
    worker.respond(firstRequest.id, { status: "ok", value: undefined });
    await expect(firstUpdate).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    const nextInput: RendererInput = {
      ...input,
      axisDomains: {
        ...input.axisDomains,
        timeAxis: {
          ...input.axisDomains.timeAxis,
          source: "fixed",
          domain: [0.5, 1.5],
        },
      },
    };
    const secondUpdate = bridge.setRenderInput(nextInput);
    const secondRequest = worker.messages[2]?.message as RendererWorkerRequest;
    expect(secondRequest.type).toBe("setAxisDomains");
    expect(secondRequest.payload).toEqual(nextInput.axisDomains);
    expect(worker.messages[2]?.transfer).toEqual([]);
    worker.respond(secondRequest.id, { status: "ok", value: undefined });
    await expect(secondUpdate).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
  });

  test("resident inputs bind metadata without transfers and domain updates do not repost sources", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const base = rendererInput();
    const input: RendererInput = {
      ...base,
      data: normalizeChartData<Record<string, number>>({
        definition: base.definition,
        data: {
          time: rangeField({ start: 0, step: 1, length: 3 }),
          temperature: residentNumericField({ id: "stream", column: 0 }, 3, [10, 20]),
          pressure: residentNumericField({ id: "stream", column: 1 }, 3, [100, 120]),
        },
      }),
    };
    const initialization = bridge.initialize(surface());
    worker.respond((worker.messages[0].message as RendererWorkerRequest).id, {
      status: "ok",
      value: undefined,
    });
    await initialization;
    const update = bridge.setRenderInput(input);
    const request = worker.messages[1].message as RendererWorkerRequest;
    const payload = request.payload as RendererInput;
    expect(payload.data.fields.get("temperature")).toMatchObject({
      kind: "numeric",
      source: { id: "stream", column: 0 },
      chunks: [],
      sync: "replace",
    });
    expect(worker.messages[1].transfer).toEqual([]);
    worker.respond(request.id, { status: "ok", value: undefined });
    await update;
    const domains = {
      ...input.axisDomains,
      timeAxis: { ...input.axisDomains.timeAxis, domain: [0.5, 1.5] as const },
    };
    const zoom = bridge.setRenderInput({ ...input, axisDomains: domains });
    const zoomRequest = worker.messages[2].message as RendererWorkerRequest;
    expect(zoomRequest.type).toBe("setAxisDomains");
    expect(zoomRequest.payload).toEqual(domains);
    expect(worker.messages[2].transfer).toEqual([]);
    worker.respond(zoomRequest.id, { status: "ok", value: undefined });
    await zoom;
    expect(worker.messages).toHaveLength(3);
  });

  test("worker bridge transfers packed nullable columns without dense null slots", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const base = rendererInput();
    const presence = Uint8Array.from([0b0101]);
    const packedValues = Float64Array.from([10, 15]);
    const input: RendererInput = {
      ...base,
      data: normalizeChartData<Record<string, number>>({
        definition: base.definition,
        data: {
          time: rangeField({ start: 0, step: 1, length: 4 }),
          temperature: nullableNumericField([{ length: 4, presence, values: packedValues }]),
          pressure: [100, 110, 120, 130],
        },
      }),
    };

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await initialization;

    const update = bridge.setRenderInput(input);
    const request = worker.messages[1]?.message as RendererWorkerRequest;
    const payload = request.payload as {
      data: {
        fields: Map<
          string,
          {
            kind: string;
            length: number;
            chunks?: readonly {
              length: number;
              presence: Uint8Array;
              values: Float64Array;
            }[];
          }
        >;
      };
    };
    const temperature = payload.data.fields.get("temperature");
    expect(temperature).toMatchObject({
      kind: "nullableNumeric",
      length: 4,
      chunks: [{ length: 4 }],
    });
    expect(temperature?.chunks?.[0]?.values).toHaveLength(2);
    expect(temperature?.chunks?.[0]?.presence).toEqual(presence);
    expect(worker.messages[1]?.transfer).toContain(temperature?.chunks?.[0]?.values.buffer);
    expect(worker.messages[1]?.transfer).toContain(temperature?.chunks?.[0]?.presence.buffer);

    worker.respond(request.id, { status: "ok", value: undefined });
    await update;
  });

  test("worker bridge sends live series colors without renderer input or column payloads", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    const inputUpdate = bridge.setRenderInput(rendererInput());
    const inputRequest = worker.messages[1]?.message as RendererWorkerRequest;
    worker.respond(inputRequest.id, { status: "ok", value: undefined });
    await expect(inputUpdate).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    const styleUpdate = bridge.setSeriesStyles([
      { seriesId: "temperature", color: [0.9, 0.1, 0.2, 1] },
    ]);
    await flushPromises();
    const styleMessage = worker.messages[2];
    expect(styleMessage?.message).toMatchObject({
      type: "setSeriesStyles",
      payload: [{ seriesId: "temperature", color: [0.9, 0.1, 0.2, 1] }],
    });
    expect(styleMessage?.transfer).toEqual([]);
    worker.respond((styleMessage?.message as RendererWorkerRequest).id, {
      status: "ok",
      value: undefined,
    });
    await expect(styleUpdate).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    expect(
      worker.messages.filter(
        ({ message }) => (message as RendererWorkerRequest).type === "setRenderInput",
      ),
    ).toHaveLength(1);
  });

  test("worker bridge sends transient series emphasis without data payloads", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await initialization;

    const emphasis = bridge.setSeriesEmphasis!({
      seriesId: "temperature",
      dimOpacity: 0.18,
    });
    await flushPromises();
    const request = worker.messages[1];
    expect(request?.message).toMatchObject({
      type: "setSeriesEmphasis",
      payload: { seriesId: "temperature", dimOpacity: 0.18 },
    });
    expect(request?.transfer).toEqual([]);
    worker.respond((request?.message as RendererWorkerRequest).id, {
      status: "ok",
      value: undefined,
    });
    await expect(emphasis).resolves.toEqual({ status: "ok", value: undefined });
  });

  test("retrying a failed post includes columns the worker never received", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
    const initialization = bridge.initialize(surface());
    worker.respond(1, { status: "ok", value: undefined });
    await initialization;
    const input = rendererInput();
    vi.spyOn(worker, "postMessage").mockImplementationOnce(() => {
      throw new Error("Could not clone message");
    });
    expect((await bridge.setRenderInput(input)).status).toBe("error");
    const retry = bridge.setRenderInput(input);
    try {
      const request = worker.messages[worker.messages.length - 1]!.message as RendererWorkerRequest;
      const payload = request.payload as {
        data: { fields: Map<string, { sync: string; chunks?: Float64Array[] }> };
      };
      for (const [id, field] of payload.data.fields) {
        expect(field.sync).toBe("replace");
        const source = input.data.fields.get(id);
        if (source?.kind !== "numeric") throw new Error("Expected a numeric source");
        expect(field.chunks).toEqual(source.chunks);
      }
      worker.respond(request.id, { status: "ok", value: undefined });
      expect((await retry).status).toBe("ok");
    } finally {
      bridge.disposeSource();
      await retry;
    }
  });

  test("worker bridge coalesces waiting domains after installing the source input", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const input = rendererInput();

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    const firstUpdate = bridge.setRenderInput(input);
    const firstRequest = worker.messages[1]?.message as RendererWorkerRequest;
    expect(firstRequest.revision).toBe(1);

    const secondInput: RendererInput = {
      ...input,
      axisDomains: {
        ...input.axisDomains,
        timeAxis: { source: "fixed", domain: [0.25, 1.75], contributors: [] },
      },
    };
    const thirdInput: RendererInput = {
      ...input,
      axisDomains: {
        ...input.axisDomains,
        timeAxis: { source: "fixed", domain: [0.5, 1.5], contributors: [] },
      },
    };
    const secondUpdate = bridge.setRenderInput(secondInput);
    const thirdUpdate = bridge.setRenderInput(thirdInput);
    expect(worker.messages).toHaveLength(2);

    worker.respond(firstRequest.id, { status: "ok", value: undefined });
    await expect(firstUpdate).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    await flushPromises();

    expect(worker.messages).toHaveLength(3);
    const coalescedRequest = worker.messages[2]?.message as RendererWorkerRequest;
    expect(coalescedRequest).toMatchObject({
      type: "setAxisDomains",
      revision: 2,
    });
    expect((coalescedRequest.payload as RendererInput["axisDomains"]).timeAxis?.domain).toEqual([
      0.5, 1.5,
    ]);

    worker.respond(coalescedRequest.id, { status: "ok", value: undefined });
    await expect(Promise.all([secondUpdate, thirdUpdate])).resolves.toEqual([
      { status: "ok", value: undefined },
      { status: "ok", value: undefined },
    ]);
  });

  test("worker bridge resizes without reposting the transferred canvas", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });

    const resize = bridge.resize(surface());
    const resizeRequest = worker.messages[1]?.message as RendererWorkerRequest;
    expect(resizeRequest).toEqual({
      id: 2,
      type: "resize",
      payload: {
        width: 800,
        height: 400,
        devicePixelRatio: 1,
      },
    });
    expect(worker.messages[1]?.transfer).toEqual([]);

    worker.respond(resizeRequest.id, { status: "ok", value: undefined });
    await expect(resize).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
  });

  test("frees the existing native chart before reinitializing", async () => {
    const frees: string[] = [];
    const firstChart = nativeChart({ free: () => frees.push("first") });
    const secondChart = nativeChart({ free: () => frees.push("second") });
    const charts = [firstChart, secondChart];
    let chartIndex = 0;
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => charts[chartIndex++] ?? secondChart,
      }),
    });

    await expect(bridge.initialize(surface())).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(frees).toEqual([]);

    await expect(bridge.initialize(surface())).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(frees).toEqual(["first"]);

    bridge.destroy();
    expect(frees).toEqual(["first", "second"]);
  });

  test("failed reinitialization clears the freed native chart", async () => {
    const frees: string[] = [];
    let initialization = 0;
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => {
          initialization += 1;
          if (initialization === 1) {
            return nativeChart({ free: () => frees.push("first") });
          }
          throw new Error("replacement failed");
        },
      }),
    });

    await expect(bridge.initialize(surface())).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    await expect(bridge.initialize(surface())).resolves.toMatchObject({
      status: "error",
      error: { code: "wasm_load_failed" },
    });
    expect(frees).toEqual(["first"]);

    await expect(bridge.render()).resolves.toMatchObject({
      status: "error",
      error: { code: "renderer_not_initialized" },
    });
    bridge.destroy();
    expect(frees).toEqual(["first"]);
  });

  test("ignores stale overlapping initialization results", async () => {
    const frees: string[] = [];
    const resizes: string[] = [];
    const pendingCharts: Array<(chart: WasmKvickChart) => void> = [];
    const firstChart = nativeChart({
      free: () => frees.push("first"),
      resize_with_device_pixel_ratio: () => resizes.push("first"),
      render: () => ({ chart: "first" }),
    });
    const secondChart = nativeChart({
      free: () => frees.push("second"),
      resize_with_device_pixel_ratio: () => resizes.push("second"),
      render: () => ({ chart: "second" }),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () =>
          new Promise<WasmKvickChart>((resolve) => {
            pendingCharts.push(resolve);
          }),
      }),
    });

    const firstInitialization = bridge.initialize(surface());
    await flushPromises();
    const secondInitialization = bridge.initialize(surface());
    await flushPromises();

    expect(pendingCharts).toHaveLength(2);
    pendingCharts[1]?.(secondChart);
    await expect(secondInitialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(resizes).toEqual(["second"]);

    pendingCharts[0]?.(firstChart);
    await expect(firstInitialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(frees).toEqual(["first"]);
    await expect(bridge.render()).resolves.toEqual({
      status: "ok",
      value: { rendered: true, stats: { chart: "second" } },
    });

    bridge.destroy();
    expect(frees).toEqual(["first", "second"]);
  });

  test("frees native chart produced after destroy", async () => {
    const frees: string[] = [];
    const pendingCharts: Array<(chart: WasmKvickChart) => void> = [];
    const chart = nativeChart({
      free: () => frees.push("late"),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () =>
          new Promise<WasmKvickChart>((resolve) => {
            pendingCharts.push(resolve);
          }),
      }),
    });

    const initialization = bridge.initialize(surface());
    await flushPromises();
    expect(pendingCharts).toHaveLength(1);

    bridge.destroy();
    pendingCharts[0]?.(chart);
    await expect(initialization).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(frees).toEqual(["late"]);
    await expect(bridge.render()).resolves.toMatchObject({
      status: "error",
      error: { code: "renderer_not_initialized" },
    });
  });

  test("ingests packed nullable values without allocating missing slots or resending on zoom", async () => {
    const operations: unknown[] = [];
    let releasedSnapshots = 0;
    const chart = nativeChart({
      begin_source_replacement: () => {
        releasedSnapshots++;
      },
      remove_column: (id) => operations.push(["remove", id]),
      reset_nullable_column: (id) => operations.push(["reset", id]),
      append_nullable_chunk: (id, length, presence, bitmap, values) =>
        operations.push([id, length, presence, [...bitmap], [...values]]),
      register_numeric_column: () => {
        throw new Error("Nullable data must stay packed");
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    const input = rendererInput();
    const normalized = normalizeChartData<Record<string, number>>({
      definition: {
        ...input.definition,
        series: [input.definition.series[0]!],
      },
      data: {
        time: rangeField({ start: 0, step: 1, length: 100_005 }),
        temperature: nullableNumericField([
          { length: 100_000, presence: "none", values: new Float64Array() },
          {
            length: 5,
            presence: new Uint8Array([0b10101]),
            values: new Float64Array([1.125, 2.25, 3.5]),
          },
        ]),
      },
    });
    const packedInput = { ...input, data: normalized };
    await bridge.initialize(surface());
    expect((await bridge.setRenderInput(packedInput)).status).toBe("ok");
    expect(operations).toEqual([
      ["reset", "temperature"],
      ["temperature", 100_000, 0, [], []],
      ["temperature", 5, 2, [21], [1.125, 2.25, 3.5]],
    ]);
    operations.length = 0;
    expect(
      (
        await bridge.setRenderInput({
          ...packedInput,
          axisDomains: {
            timeAxis: {
              source: "fixed",
              contributors: [],
              domain: [100_000, 100_005],
            },
          },
        })
      ).status,
    ).toBe("ok");
    expect(operations).toEqual([]);
    expect(releasedSnapshots).toBe(0);
    const fields = new Map(packedInput.data.fields);
    const column = fields.get("temperature")!;
    if (column.kind !== "nullableNumeric") throw new Error("Expected nullable fixture");
    fields.set("temperature", { ...column, revision: column.revision + 1 });
    expect(
      (
        await bridge.setRenderInput({
          ...packedInput,
          data: {
            ...packedInput.data,
            fields,
            revision: packedInput.data.revision + 1,
          },
        })
      ).status,
    ).toBe("ok");
    expect(releasedSnapshots).toBe(1);
    operations.length = 0;
    fields.delete("temperature");
    fields.set("replacement", { ...column, revision: column.revision + 2 });
    expect(
      (
        await bridge.setRenderInput({
          ...packedInput,
          data: {
            ...packedInput.data,
            fields: new Map(fields),
            revision: packedInput.data.revision + 2,
          },
        })
      ).status,
    ).toBe("ok");
    expect(operations[0]).toEqual(["remove", "temperature"]);
    expect(operations[1]).toEqual(["reset", "replacement"]);
    expect(releasedSnapshots).toBe(2);
  });

  test("registers normalized data columns before native render input", async () => {
    const operations: unknown[] = [];
    const chart = nativeChart({
      register_numeric_column: (fieldId, values) => {
        operations.push({
          type: "register_numeric",
          fieldId,
          values: Array.from(values),
          tight: values.byteOffset === 0 && values.byteLength === values.buffer.byteLength,
        });
      },
      set_render_input: (input) => {
        operations.push({ type: "set_render_input", input });
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());
    await bridge.setRenderInput(rendererInput());

    expect(operations.map((operation) => (operation as { type: string }).type)).toEqual([
      "register_numeric",
      "register_numeric",
      "register_numeric",
      "set_render_input",
    ]);
    expect(operations[0]).toEqual({
      type: "register_numeric",
      fieldId: "time",
      values: [0, 1, 2],
      tight: true,
    });
    expect(operations[3]).toMatchObject({
      type: "set_render_input",
      input: {
        surface: {
          width: 800,
          height: 400,
          devicePixelRatio: 1,
        },
        data: {
          rowCount: 3,
          fields: [
            { fieldId: "time", kind: "numeric", length: 3 },
            { fieldId: "temperature", kind: "numeric", length: 3 },
            { fieldId: "pressure", kind: "numeric", length: 3 },
          ],
        },
        axes: [
          {
            id: "timeAxis",
            dimension: "x",
            type: "time",
            side: "bottom",
            label: "Time",
          },
          {
            id: "temperatureAxis",
            dimension: "y",
            type: "number",
            side: "left",
          },
          { id: "pressureAxis", dimension: "y", type: "number", side: "right" },
        ],
        panes: [
          {
            id: "main",
            xAxes: ["timeAxis"],
            yAxes: ["temperatureAxis", "pressureAxis"],
          },
        ],
        plotRects: [{ paneId: "main", x: 80, y: 40, width: 500, height: 260 }],
        axisDomains: {
          timeAxis: { domain: [0, 2] },
          temperatureAxis: { domain: [10, 20] },
          pressureAxis: { domain: [100, 120] },
        },
        seriesVisibility: {
          temperature: true,
          pressure: true,
        },
        series: [
          {
            id: "temperature",
            type: "line",
            pane: "main",
            x: "time",
            xAxis: "timeAxis",
            y: "temperature",
            yAxis: "temperatureAxis",
            visible: true,
            length: 3,
          },
          {
            id: "pressure",
            type: "line",
            pane: "main",
            x: "time",
            xAxis: "timeAxis",
            y: "pressure",
            yAxis: "pressureAxis",
            visible: true,
            length: 3,
          },
        ],
      },
    });
    const nativeInput = (
      operations[3] as {
        readonly input: {
          readonly axes: readonly { readonly scale: unknown }[];
        };
      }
    ).input;
    expect(nativeInput.axes.map((axis) => axis.scale)).toEqual([
      { type: "time", clamp: false, reverse: false },
      { type: "linear", clamp: false, reverse: false },
      { type: "linear", clamp: false, reverse: false },
    ]);
  });

  test("forwards explicit reset domains to the native axes", async () => {
    const renderInputs: unknown[] = [];
    const chart = nativeChart({ set_render_input: (input) => renderInputs.push(input) });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(surface());
    const input = rendererInput();
    await bridge.setRenderInput({ ...input, definition: { ...input.definition, axes: input.definition.axes.map((axis, index) => index === 0 ? { ...axis, resetDomain: [100, 200] } : axis) } });
    const native = renderInputs[renderInputs.length - 1] as { axes: { resetDomain?: readonly [number, number] }[] };
    expect(native.axes[0]?.resetDomain).toEqual([100, 200]);
    expect(native.axes[1]?.resetDomain).toBeUndefined();
    bridge.destroy();
  });

  test("forwards opt-in data navigation bounds to the native axes", async () => {
    const renderInputs: unknown[] = [];
    const chart = nativeChart({ set_render_input: (input) => renderInputs.push(input) });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(surface());
    const input = rendererInput();
    await bridge.setRenderInput({ ...input, definition: { ...input.definition, axes: input.definition.axes.map((axis, index) => index === 0 ? { ...axis, constrainToData: true } : axis) } });
    const native = renderInputs[renderInputs.length - 1] as { axes: { constrainToData?: boolean }[] };
    expect(native.axes[0]?.constrainToData).toBe(true);
    expect(native.axes[1]?.constrainToData).toBeUndefined();
    bridge.destroy();
  });

  test.each(["smooth", "step-after", "step-before"] as const)("forwards curve, dash, variable area baselines, and zero lines (%s)", async (curve) => {
    const renderInputs: unknown[] = [];
    const chart = nativeChart({
      set_render_input: (input) => renderInputs.push(input),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    const input = rendererInput();
    const definition: RendererInput["definition"] = {
      ...input.definition,
      axes: input.definition.axes.map((axis) =>
        axis.id === "temperatureAxis"
          ? {
              ...axis,
              zeroLine: { color: [0.4, 0.4, 0.45, 1], width: 1.5 },
            }
          : axis,
      ),
      series: input.definition.series.map((series) =>
        series.id === "temperature"
          ? {
              ...series,
              type: "area" as const,
              baselineField: "pressure",
              curve,
              stroke: { dash: "dash-dot" as const, width: 2 },
            }
          : series,
      ),
    };

    await bridge.initialize(surface());
    await bridge.setRenderInput({ ...input, definition });

    expect(renderInputs[renderInputs.length - 1]).toMatchObject({
      axes: [
        { id: "timeAxis" },
        {
          id: "temperatureAxis",
          zeroLine: { color: [0.4, 0.4, 0.45, 1], width: 1.5 },
        },
        { id: "pressureAxis" },
      ],
      series: [
        {
          id: "temperature",
          type: "area",
          baselineField: "pressure",
          curve,
          stroke: { dash: "dash-dot", width: 2 },
          length: 3,
        },
        { id: "pressure" },
      ],
    });
  });

  test("tells the engine which areas stand on others", async () => {
    const renderInputs: unknown[] = [];
    const chart = nativeChart({ set_render_input: (input) => renderInputs.push(input) });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(surface());
    const input = rendererInput();
    const series = input.definition.series.map((series, index) => ({
      ...series, type: "area" as const, ...(index === 0 ? { stack: "all" } : {}),
    }));
    await bridge.setRenderInput({ ...input, definition: { ...input.definition, series } });
    const native = renderInputs[renderInputs.length - 1] as { series: { stacked?: boolean }[] };
    expect(native.series.map(({ stacked }) => stacked)).toEqual([true, undefined]);
    bridge.destroy();
  });

  test("appends renderer data columns when normalized fields grow by prefix", async () => {
    const operations: unknown[] = [];
    const chart = nativeChart({
      register_numeric_column: (fieldId, values) => {
        operations.push({
          type: "register_numeric",
          fieldId,
          values: Array.from(values),
        });
      },
      append_numeric_column: (fieldId, values) => {
        operations.push({
          type: "append_numeric",
          fieldId,
          values: Array.from(values),
          tight: values.byteOffset === 0 && values.byteLength === values.buffer.byteLength,
        });
      },
      register_range_column: (fieldId, start, step, length) => {
        operations.push({
          type: "register_range",
          fieldId,
          start,
          step,
          length,
        });
      },
      append_range_column: (fieldId, appendedLength) => {
        operations.push({ type: "append_range", fieldId, appendedLength });
      },
      set_render_input: () => {
        operations.push({ type: "set_render_input" });
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());
    const firstInput = rangeRendererInput(3);
    await bridge.setRenderInput(firstInput);
    operations.length = 0;
    await bridge.setRenderInput(asAppendRendererInput(firstInput, rangeRendererInput(5)));

    expect(operations).toEqual([
      { type: "append_range", fieldId: "time", appendedLength: 2 },
      {
        type: "append_numeric",
        fieldId: "temperature",
        values: [12, 16],
        tight: true,
      },
      {
        type: "append_numeric",
        fieldId: "pressure",
        values: [112, 116],
        tight: true,
      },
      { type: "set_render_input" },
    ]);
  });

  test("a chart whose memory is full draws the rows that fit, until it gets other data", async () => {
    let room = 4;
    const appended: number[] = [];
    const rows: number[] = [];
    const fields: number[][] = [];
    const store = (values: Float64Array) => {
      if (values.length > room) throw "The memory of the chart is full";
    };
    const chart = nativeChart({
      append_numeric_column: (_, values) => {
        store(values);
        appended.push(values.length);
      },
      replace_numeric_column: (_, values) => store(values),
      set_render_input: (input) => {
        const { data } = input as RendererInput;
        rows.push(data.rowCount);
        fields.push([...data.fields.values()].map((field) => field.length));
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    await bridge.initialize(surface());
    const three = rangeRendererInput(3);
    expect(await bridge.setRenderInput(three)).toMatchObject({ status: "ok" });
    expect((await bridge.render() as { value: object }).value).not.toHaveProperty("rowsInMemory");

    room = 1;
    const five = asAppendRendererInput(three, rangeRendererInput(5));
    expect(await bridge.setRenderInput(five)).toMatchObject({ status: "ok" });
    expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: 3 } });
    // Later rows cannot follow the ones that are missing, even if they had room.
    room = 4;
    await bridge.setRenderInput({ ...five });
    expect(appended).toEqual([]);

    await bridge.setRenderInput(rangeRendererInput(3));
    expect((await bridge.render() as { value: object }).value).not.toHaveProperty("rowsInMemory");
    expect(rows).toEqual([3, 3, 3, 3]);
    expect(fields[1]).toEqual([3, 3, 3]);
  });

  test("a chart that cannot be drawn for lack of memory drops its last rows until it can", async () => {
    let drawable = 300_000;
    const rows: number[] = [];
    const kept: number[] = [];
    const full = "The memory of the chart is full";
    const chart = nativeChart({
      native_rows_that_fit: () => 280_000,
      native_keep_values: (_, length) => void kept.push(length),
      set_render_input: (input) => {
        const { data } = input as RendererInput;
        rows.push(data.rowCount);
        if (data.rowCount > 300_000) throw full;
      },
      // Some charts only run out of memory while their picture is made.
      prepare_native_scene_step: () => {
        if (last(rows) > drawable) throw full;
        return 0;
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    await bridge.initialize(surface());
    const input = rangeRendererInput(400_000);
    expect(await bridge.setRenderInput(input)).toMatchObject({ status: "ok" });
    // As many as fit, in whole blocks.
    expect(rows).toEqual([400_000, 262_144]);
    expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: 262_144 } });
    drawable = 200_000;
    expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: 131_072 } });
    expect(new Set(kept)).toEqual(new Set([262_144, 131_072]));
    // Without a row that could still leave, the reason shows.
    drawable = 0;
    expect(await bridge.render()).toMatchObject({ status: "error", error: { cause: full } });
  });

  test("replaces renderer data columns when normalized values change in place", async () => {
    const operations: unknown[] = [];
    const chart = nativeChart({
      register_numeric_column: (fieldId, values) => {
        operations.push({
          type: "register_numeric",
          fieldId,
          values: Array.from(values),
        });
      },
      replace_numeric_column: (fieldId, values) => {
        operations.push({
          type: "replace_numeric",
          fieldId,
          values: Array.from(values),
        });
      },
      set_render_input: () => {
        operations.push({ type: "set_render_input" });
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });
    const input = rendererInput();

    await bridge.initialize(surface());
    await bridge.setRenderInput(input);
    operations.length = 0;
    const replacementData = normalizeChartData<Record<string, number>>({
      definition: input.definition,
      data: {
        time: new Float64Array([0, 1, 2]),
        temperature: new Float64Array([10, 18, 15]),
        pressure: new Float64Array([100, 120, 110]),
      },
    });
    const replacementFields = new Map(input.data.fields);
    const replacementTemperature = replacementData.fields.get("temperature");
    if (!replacementTemperature) {
      throw new Error("Expected replacement temperature field");
    }
    replacementFields.set("temperature", replacementTemperature);
    await bridge.setRenderInput({
      ...input,
      data: { ...replacementData, fields: replacementFields },
    });

    expect(operations).toEqual([
      { type: "replace_numeric", fieldId: "temperature", values: [10, 18, 15] },
      { type: "set_render_input" },
    ]);
  });

  test("runs transform pipelines in WASM and reuses results until source data changes", async () => {
    const transformRequests: unknown[] = [];
    const renderInputs: unknown[] = [];
    const chart = nativeChart({
      apply_series_transforms: (requests) => {
        transformRequests.push(requests);
        return [
          {
            seriesId: "temperature",
            xFieldId: "__kvickchart_transform_temperature_x",
            yFieldId: "__kvickchart_transform_temperature_y",
            length: 2,
          },
        ];
      },
      set_render_input: (input) => {
        renderInputs.push(input);
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    const input = rendererInput();
    const transformedInput: RendererInput = {
      ...input,
      definition: {
        ...input.definition,
        series: input.definition.series.map((series) =>
          series.id === "temperature"
            ? {
                ...series,
                transforms: [{ type: "filter", field: "y", operator: "gte", value: 15 }],
              }
            : series,
        ),
      },
    };

    await bridge.initialize(surface());
    await bridge.setRenderInput(transformedInput);
    await bridge.setRenderInput({
      ...transformedInput,
      axisDomains: {
        ...transformedInput.axisDomains,
        timeAxis: { source: "fixed", domain: [0.5, 1.5], contributors: [] },
      },
    });

    expect(transformRequests).toHaveLength(1);
    expect(transformRequests[0]).toEqual([
      {
        seriesId: "temperature",
        xFieldId: "time",
        yFieldId: "temperature",
        transforms: [{ type: "filter", field: "y", operator: "gte", value: 15 }],
      },
    ]);
    const nativeInput = renderInputs[renderInputs.length - 1] as {
      readonly data: {
        readonly fields: readonly { readonly fieldId: string }[];
      };
      readonly series: readonly {
        readonly id: string;
        readonly x: string;
        readonly y: string;
        readonly length: number;
      }[];
    };
    expect(nativeInput.data.fields.map((field) => field.fieldId)).toEqual(
      expect.arrayContaining([
        "__kvickchart_transform_temperature_x",
        "__kvickchart_transform_temperature_y",
      ]),
    );
    expect(nativeInput.series.find((series) => series.id === "temperature")).toMatchObject({
      x: "__kvickchart_transform_temperature_x",
      y: "__kvickchart_transform_temperature_y",
      length: 2,
    });
  });

  test("recomputes only the transform pipelines whose source data changed", async () => {
    const transformRequests: (readonly Record<string, unknown>[])[] = [];
    const chart = nativeChart({
      apply_series_transforms: (requests) => {
        transformRequests.push(requests as readonly Record<string, unknown>[]);
        return requests
          .filter((request) => !("retain" in request))
          .map((request) => ({
            seriesId: request.seriesId,
            xFieldId: `__kvickchart_transform_${request.seriesId}_x`,
            yFieldId: `__kvickchart_transform_${request.seriesId}_y`,
            length: 2,
          }));
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    const input = rendererInput();
    const window = { type: "window", field: "y", operation: "mean", size: 2 } as const;
    const transformedInput: RendererInput = {
      ...input,
      definition: {
        ...input.definition,
        series: input.definition.series.map((series) => ({
          ...series,
          transforms: [window],
        })),
      },
    };

    await bridge.initialize(surface());
    await bridge.setRenderInput(transformedInput);
    const replacement = normalizeChartData<Record<string, number>>({
      definition: input.definition,
      data: {
        time: new Float64Array([0, 1, 2]),
        temperature: new Float64Array([10, 18, 15]),
        pressure: new Float64Array([100, 120, 110]),
      },
    });
    const fields = new Map(transformedInput.data.fields);
    fields.set("temperature", replacement.fields.get("temperature")!);
    await bridge.setRenderInput({
      ...transformedInput,
      data: { ...transformedInput.data, fields, revision: transformedInput.data.revision + 1 },
    });

    expect(transformRequests).toHaveLength(2);
    expect(transformRequests[0].map((request) => "retain" in request)).toEqual([false, false]);
    expect(transformRequests[1]).toEqual([
      expect.objectContaining({ seriesId: "temperature", transforms: [window] }),
      { seriesId: "pressure", xFieldId: "time", yFieldId: "pressure", retain: true },
    ]);
  });

  test("forwards native axis ticks", async () => {
    const calls: unknown[] = [];
    const chart = nativeChart({
      native_axis_ticks: (paneId, axisId, tickCount) => {
        calls.push({ paneId, axisId, tickCount });
        return {
          active: true,
          paneId,
          axisId,
          dimension: "y",
          side: "left",
          ticks: [{ value: 10, position: 300, x: 80, y: 300 }],
        };
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());

    await expect(
      bridge.axisTicks({
        paneId: "main",
        axisId: "temperatureAxis",
        tickCount: 4,
      }),
    ).resolves.toEqual({
      status: "ok",
      value: {
        active: true,
        paneId: "main",
        axisId: "temperatureAxis",
        dimension: "y",
        side: "left",
        ticks: [{ value: 10, position: 300, x: 80, y: 300 }],
      },
    });
    expect(calls).toEqual([{ paneId: "main", axisId: "temperatureAxis", tickCount: 4 }]);
  });

  test("returns renderer-authoritative resolved axis domains", async () => {
    const domains = rendererInput().axisDomains;
    const chart = nativeChart({
      native_resolved_axis_domains: () =>
        new Map(Object.entries(domains)) as unknown as typeof domains,
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });

    await bridge.initialize(surface());

    await expect(bridge.resolvedAxisDomains()).resolves.toEqual({
      status: "ok",
      value: domains,
    });
  });

  test("pan proposals wait for a presented GPU frame before publishing overlay coordinates", async () => {
    let frames = 0;
    const chart = nativeChart({
      native_axis_domain_proposal: () => ({ active: true, paneId: "main", axes: [{ axisId: "timeAxis", dimension: "x", next: { source: "fixed", domain: [0.5, 1.5] } }] }),
      render: () => { frames++; },
      last_frame_stats: () => ({ renderer: { presented: frames >= 3, path: frames < 3 ? "native-pane-pan-preview-coalesced" : "native-pane-pan-preview" } }),
    });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(surface());
    const result = await bridge.axisDomainProposal({ type: "pan", interactionId: "drag", startX: 100, startY: 100, x: 120, y: 100, mode: "x", preview: true });
    expect(result.status).toBe("ok");
    expect(frames).toBe(3);
    bridge.destroy();
  });

  test("deep scatter previews prepare cooperatively before drawing and cancel on reset", async () => {
    let waiting = true;
    let frames = 0;
    const flags: (boolean | undefined)[] = [];
    const chart = nativeChart({
      prepare_native_scene_step: (previewOnly) => {
        flags.push(previewOnly);
        return waiting ? 2 : 0;
      },
      native_axis_domain_proposal: (request) => request.type === "reset" ? { active: false } : ({
        active: true, paneId: "main", axes: [{ axisId: "timeAxis", dimension: "x", next: { source: "fixed", domain: [0.5, 1.5] } }],
      }),
      render: () => { frames++; },
    });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(surface());
    const request = { type: "wheel" as const, basis: { timeAxis: [0, 1] as const }, x: 120, y: 100, deltaY: -60, mode: "x" as const, preview: true };
    const pending = bridge.axisDomainProposal(request);
    await bridge.pick({ x: 120, y: 100 });
    expect(flags).toEqual([true]);
    expect(frames).toBe(0);
    waiting = false;
    expect((await pending).status).toBe("ok");
    expect(frames).toBe(1);
    waiting = true;
    const cancelled = bridge.axisDomainProposal(request);
    await bridge.axisDomainProposal({ type: "reset", x: 120, y: 100, mode: "x" });
    await expect(cancelled).resolves.toEqual({ status: "ok", value: { active: false } });
    expect(frames).toBe(1);
    bridge.destroy();
  });

  test("a newer reset cancels a pan waiting for its GPU presentation", async () => {
    const chart = nativeChart({
      native_axis_domain_proposal: (request) => request.type === "reset" ? { active: false } : ({ active: true, paneId: "main", axes: [{ axisId: "timeAxis", dimension: "x", next: { source: "fixed", domain: [0.5, 1.5] } }] }),
      last_frame_stats: () => ({ renderer: { presented: false, path: "native-pane-pan-preview-coalesced" } }),
    });
    const bridge = createWasmRendererBridge({ loadWasm: async () => ({ create_chart_offscreen: async () => chart }) });
    await bridge.initialize(surface());
    const pending = bridge.axisDomainProposal({ type: "pan", interactionId: "drag", startX: 100, startY: 100, x: 120, y: 100, mode: "x", preview: true });
    const reset = bridge.axisDomainProposal({ type: "reset", x: 120, y: 100, mode: "x" });
    await expect(pending).resolves.toEqual({ status: "ok", value: { active: false } });
    await expect(reset).resolves.toEqual({ status: "ok", value: { active: false } });
    bridge.destroy();
  });

  test("forwards native axis-domain proposals and renders immediate native previews", async () => {
    let forwardedRequest: unknown;
    const operations: unknown[] = [];
    const chart = nativeChart({
      native_axis_domain_proposal: (request) => {
        forwardedRequest = request;
        return {
          active: true,
          paneId: "main",
          axes: [
            {
              axisId: "timeAxis",
              dimension: "x",
              next: { source: "fixed", domain: [0.5, 1.5] },
            },
          ],
        };
      },
      native_preview_axis_domains: (previews) => {
        operations.push({ type: "native_preview_axis_domains", previews });
      },
      render: () => {
        operations.push({ type: "render" });
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });
    const request = {
      type: "wheel" as const,
      basis: { timeAxis: [0, 2] as const },
      x: 330,
      y: 170,
      deltaY: -100,
      mode: "x" as const,
      preview: true,
    };

    await bridge.initialize(surface());
    await bridge.setRenderInput(rendererInput());

    await expect(bridge.axisDomainProposal(request)).resolves.toEqual({
      status: "ok",
      value: {
        active: true,
        paneId: "main",
        axes: [
          {
            axisId: "timeAxis",
            dimension: "x",
            next: { source: "fixed", domain: [0.5, 1.5] },
          },
        ],
      },
    });
    expect(forwardedRequest).toEqual(request);
    expect(operations).toEqual([
      {
        type: "native_preview_axis_domains",
        previews: [{ axisId: "timeAxis", domain: [0.5, 1.5] }],
      },
      { type: "render" },
    ]);
  });

  test("does not preview reset, selection, or data-following native proposals", async () => {
    const operations: unknown[] = [];
    const chart = nativeChart({
      native_axis_domain_proposal: (request) => ({
        active: true,
        paneId: "main",
        axes: [
          {
            axisId: "timeAxis",
            dimension: "x",
            next:
              request.type === "select"
                ? { source: "fixed", domain: [0.5, 1.5] }
                : { source: "data" },
          },
        ],
      }),
      native_preview_axis_domains: (previews) => {
        operations.push({ type: "native_preview_axis_domains", previews });
      },
      render: () => {
        operations.push({ type: "render" });
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());

    await expect(
      bridge.axisDomainProposal({ type: "reset", x: 330, y: 170, mode: "x" }),
    ).resolves.toMatchObject({
      status: "ok",
      value: { active: true },
    });
    expect(operations).toEqual([]);

    await expect(
      bridge.axisDomainProposal({
        type: "select",
        startX: 180,
        startY: 170,
        x: 430,
        y: 170,
        mode: "x",
      }),
    ).resolves.toMatchObject({
      status: "ok",
      value: { active: true },
    });
    expect(operations).toEqual([]);
  });

  test("forwards native pick requests", async () => {
    let forwardedOptions: unknown;
    const chart = nativeChart({
      native_pick: (_x, _y, options) => {
        forwardedOptions = options;
        return {
          active: true,
          paneId: "main",
          xAxisId: "timeAxis",
          x: 1,
          canvasX: 200,
          canvasY: 120,
          items: [
            {
              paneId: "main",
              seriesId: "temperature",
              xAxisId: "timeAxis",
              yAxisId: "temperatureAxis",
              index: 1,
              x: 1,
              y: 20,
              distancePx: 0,
              mark: "line",
              provenance: { sourceIndices: [1] },
              geometry: { kind: "point" },
            },
          ],
        };
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());

    await expect(bridge.pick({ x: 200, y: 120, mode: "x", scope: "axis" })).resolves.toEqual({
      status: "ok",
      value: {
        active: true,
        paneId: "main",
        xAxisId: "timeAxis",
        x: 1,
        canvasX: 200,
        canvasY: 120,
        items: [
          {
            paneId: "main",
            seriesId: "temperature",
            xAxisId: "timeAxis",
            yAxisId: "temperatureAxis",
            index: 1,
            x: 1,
            y: 20,
            distancePx: 0,
            mark: "line",
            provenance: { sourceIndices: [1] },
            geometry: { kind: "point" },
          },
        ],
      },
    });
    expect(forwardedOptions).toEqual({ mode: "x", scope: "axis" });

    await expect(
      bridge.pick({
        x: 200,
        y: 120,
        mode: "x-interpolate",
        scope: "axis",
      }),
    ).resolves.toMatchObject({
      status: "ok",
      value: { active: true },
    });
    expect(forwardedOptions).toEqual({ mode: "x-interpolate", scope: "axis" });

    await expect(
      bridge.pick({
        x: 200,
        y: 120,
        mode: "nearest",
        scope: "axis",
      } as unknown as RendererPickRequest),
    ).resolves.toMatchObject({
      status: "ok",
      value: { active: true },
    });
    expect(forwardedOptions).toEqual({ mode: "nearest" });
  });

  test("forwards native keyboard navigation requests", async () => {
    let forwardedRequest: unknown;
    const chart = nativeChart({
      native_navigate_pick: (request) => {
        forwardedRequest = request;
        return { active: false };
      },
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });
    const request = {
      paneId: "main",
      current: { seriesId: "temperature", index: 1 },
      direction: "next-series" as const,
    };

    await bridge.initialize(surface());

    await expect(bridge.navigatePick(request)).resolves.toEqual({
      status: "ok",
      value: { active: false },
    });
    expect(forwardedRequest).toEqual(request);
  });

  test("native reveal frames use one bounded driver without reinstalling or preparing dense data", async () => {
    vi.useFakeTimers();
    let remaining = 3;
    const ticks = vi.fn(() => --remaining > 0);
    const prepare = vi.fn(() => 0);
    const install = vi.fn();
    const draw = vi.fn();
    const chart = nativeChart({
      native_animate_reveal: ticks,
      prepare_native_scene_step: prepare,
      set_render_input: install,
      render: draw,
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    try {
      await bridge.initialize(surface());
      await bridge.setRenderInput({
        ...rendererInput(),
        reveal: { mode: "initial", duration: 220 },
      });
      await bridge.render();
      expect(install.mock.calls[0]?.[0].reveal).toMatchObject({ mode: "initial", duration: 220 });
      expect(install.mock.calls[0]?.[0].reveal.arrivalTime).toEqual(expect.any(Number));
      const prepares = prepare.mock.calls.length;
      await vi.advanceTimersByTimeAsync(64);
      expect(ticks).toHaveBeenCalledTimes(3);
      expect(prepare).toHaveBeenCalledTimes(prepares);
      expect(draw).toHaveBeenCalledOnce();
      expect(install).toHaveBeenCalledOnce();
      bridge.destroy();
      await vi.advanceTimersByTimeAsync(100);
      expect(ticks).toHaveBeenCalledTimes(3);
    } finally {
      bridge.destroy();
      vi.useRealTimers();
    }
  });

  test("a reveal completion update crosses the worker boundary even when data and domains stay unchanged", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
    const init = bridge.initialize(surface());
    worker.respond(1, { status: "ok", value: undefined });
    await init;
    const input = { ...rendererInput(), reveal: { mode: "append" as const, complete: false } };
    const first = bridge.setRenderInput(input);
    await flushPromises();
    worker.respond(2, { status: "ok", value: undefined });
    await first;
    const final = bridge.setRenderInput({ ...input, reveal: { ...input.reveal, complete: true } });
    await flushPromises();
    const message = worker.messages[worker.messages.length - 1]?.message as RendererWorkerRequest;
    expect(message.type).toBe("setRenderInput");
    expect((message.payload as RendererInput).reveal?.complete).toBe(true);
    worker.respond(message.id, { status: "ok", value: undefined });
    await final;
    bridge.destroy();
  });

  test("redraws after the browser restores a lost WebGL context", async () => {
    const calls: string[] = [];
    const chart = nativeChart({
      native_restore_context: () => void calls.push("restore"),
      render: () => void calls.push("render"),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
    });
    const target = surface();
    const canvas = Object.assign(target.canvas, {
      listeners: new Map<string, (event: Event) => void>(),
      addEventListener(type: string, listener: (event: Event) => void) {
        this.listeners.set(type, listener);
      },
      removeEventListener(type: string) {
        this.listeners.delete(type);
      },
    });
    await bridge.initialize(target);
    const restored = vi.fn();
    const unsubscribe = bridge.onContextRestored!(restored);
    const preventDefault = vi.fn();
    canvas.listeners.get("webglcontextlost")!({ preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalled();
    canvas.listeners.get("webglcontextrestored")!({} as Event);
    await flushPromises();
    expect(calls).toEqual(["restore", "render"]);
    expect(restored).toHaveBeenCalledTimes(1);
    unsubscribe();
    canvas.listeners.get("webglcontextrestored")!({} as Event);
    await flushPromises();
    expect(restored).toHaveBeenCalledTimes(1);
    bridge.destroy();
    expect(canvas.listeners.size).toBe(0);
  });

  test("forwards a restored context from the worker", () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
    const restored = vi.fn();
    const unsubscribe = bridge.onContextRestored!(restored);
    void bridge.initialize(surface());
    const send = () =>
      worker.onmessage?.call(worker as unknown as Worker, {
        data: { type: "contextRestored" },
      } as MessageEvent);
    send();
    expect(restored).toHaveBeenCalledTimes(1);
    unsubscribe();
    send();
    expect(restored).toHaveBeenCalledTimes(1);
  });

  test("asks once for a frame when new rows stay unseen, and again only for other rows", async () => {
    vi.useFakeTimers();
    let steps = 0;
    const chart = nativeChart({
      native_idle_step: () => {
        steps++;
        return -2;
      },
    });
    const bridge = await initializedBridge(chart);
    const needed = vi.fn();
    const restored = vi.fn();
    bridge.onContextRestored!(restored);
    const unsubscribe = bridge.onFrameNeeded!(needed);
    // What a page does for each frame that the renderer needs.
    const draw = async (input: RendererInput) => {
      await bridge.setRenderInput(input);
      await bridge.render();
      await vi.advanceTimersByTimeAsync(100);
    };
    try {
      const three = rangeRendererInput(3);
      await draw(three);
      expect(needed).toHaveBeenCalledTimes(1);
      await draw({ ...three });
      expect(steps).toBe(2);
      expect(needed).toHaveBeenCalledTimes(1);
      const five = asAppendRendererInput(three, rangeRendererInput(5));
      await draw(five);
      expect(needed).toHaveBeenCalledTimes(2);
      unsubscribe();
      await draw(asAppendRendererInput(five, rangeRendererInput(6)));
      expect(steps).toBe(4);
      expect(needed).toHaveBeenCalledTimes(2);
      expect(restored).not.toHaveBeenCalled();
    } finally {
      bridge.destroy();
      vi.useRealTimers();
    }
  });

  test("forwards from the worker that a frame is needed", () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
    const needed = vi.fn();
    const restored = vi.fn();
    bridge.onContextRestored!(restored);
    const unsubscribe = bridge.onFrameNeeded!(needed);
    void bridge.initialize(surface());
    const send = () =>
      worker.onmessage?.call(worker as unknown as Worker, {
        data: { type: "frameNeeded" },
      } as MessageEvent);
    send();
    expect(needed).toHaveBeenCalledTimes(1);
    unsubscribe();
    send();
    expect(needed).toHaveBeenCalledTimes(1);
    expect(restored).not.toHaveBeenCalled();
  });

  describe("very many new rows", () => {
    const full = "The memory of the chart is full";
    const wheel = {
      type: "wheel" as const,
      basis: { timeAxis: [0, 2] as const },
      x: 330,
      y: 170,
      deltaY: -100,
      mode: "x" as const,
      preview: true,
    };
    const zoomed = {
      active: true as const,
      paneId: "main",
      axes: [
        { axisId: "timeAxis", dimension: "x" as const, next: { source: "fixed" as const, domain: [0.5, 1.5] as const } },
      ],
    };

    test("arrive in slices with a pause after each, once and in order", async () => {
      const chart = rowChart();
      const bridge = await initializedBridge(chart.native);
      const first = rowsInput(1000);
      await bridge.setRenderInput(first);
      chart.events.length = 0;
      let done = false;
      const pauses = (async () => {
        while (!done) {
          await yieldToRendererInput();
          chart.events.push("pause");
        }
      })();
      const update = await bridge.setRenderInput(moreRows(first, [300_000, 1, 0, 450_000, 249_999]));
      done = true;
      await pauses;
      expect(update.status).toBe("ok");
      const installs = chart.events.filter((event) => typeof event === "number");
      expect(installs[0]).toBeLessThan(100_000);
      expect(installs.length).toBeGreaterThan(3);
      expect(installs).toEqual([...new Set(installs)].sort((a, b) => a - b));
      expect(last(installs)).toBe(1_001_000);
      for (const [index, event] of chart.events.entries())
        if (typeof event === "number" && index > 0) expect(chart.events[index - 1]).toBe("pause");
      chart.expectRows(1_001_000);
      bridge.destroy();
    });

    test("arrive the same in a worker, which gives their buffers away meanwhile", async () => {
      const chart = rowChart();
      const bridge = await initializedBridge(chart.native, {
        releaseSource: (field) => {
          if (field.kind !== "numeric") return;
          (field.chunks as unknown[]).length = 0;
          if (field.change.kind === "append") (field.change.chunks as unknown[]).length = 0;
        },
      });
      // The page sends the chunks that are new, without their history.
      const sent = (input: RendererInput, before?: RendererInput): RendererInput => {
        const fields = new Map<string, NormalizedDataField>();
        for (const [fieldId, field] of input.data.fields) {
          if (field.kind !== "numeric") {
            fields.set(fieldId, field);
            continue;
          }
          const previous = before?.data.fields.get(fieldId) as typeof field | undefined;
          const chunks = field.chunks.slice(previous?.chunks.length);
          fields.set(fieldId, {
            kind: "numeric",
            chunks: [...chunks],
            length: field.length,
            revision: field.revision,
            change: previous ? { kind: "append", baseRevision: previous.revision, chunks } : { kind: "replace" },
            values: new Float64Array(),
          });
        }
        return { ...input, data: { ...input.data, fields } };
      };
      const first = rowsInput(1000);
      const second = moreRows(first, [300_000, 700_000]);
      expect(await bridge.setRenderInput(sent(first))).toMatchObject({ status: "ok" });
      expect(await bridge.setRenderInput(sent(second, first))).toMatchObject({ status: "ok" });
      expect(chart.installs().length).toBeGreaterThan(4);
      chart.expectRows(1_001_000);
      bridge.destroy();
    });

    test("need no slices without any values", async () => {
      const chart = rowChart();
      const bridge = await initializedBridge(chart.native);
      const ranges = (length: number): RendererInput => {
        const input = rendererInput();
        const column = () => rangeField({ start: 0, step: 1, length });
        const data = { time: column(), temperature: column(), pressure: column() };
        return { ...input, data: normalizeChartData<Record<string, number>>({ definition: input.definition, data }) };
      };
      await bridge.setRenderInput(ranges(1000));
      expect(await bridge.setRenderInput(ranges(500_000))).toMatchObject({ status: "ok" });
      expect(chart.installs()).toEqual([1000, 500_000]);
      bridge.destroy();
    });

    test("let a zoom in between two slices and keep its view", async () => {
      // Only the slices count here, not how long the test takes for them.
      const now = vi.spyOn(performance, "now").mockReturnValue(1000);
      let waits = 3;
      const chart = rowChart({
        native_axis_domain_proposal: () => zoomed,
        native_preview_axis_domains: () => void chart.events.push("zoom"),
        prepare_native_scene_step: () => (waits-- > 0 ? 2 : 0),
        render: () => void chart.events.push("draw"),
      });
      const bridge = await initializedBridge(chart.native);
      const first = rowsInput(1000);
      await bridge.setRenderInput(first);
      chart.events.length = 0;
      const zoom = chart.afterInstall(2, () => bridge.axisDomainProposal(wheel));
      await bridge.setRenderInput(moreRows(first, [1_000_000]));
      expect(await zoom).toMatchObject({ status: "ok", value: { active: true } });
      const { events } = chart;
      // No slice comes between the request and its picture.
      expect(events.slice(0, 4)).toEqual([expect.any(Number), expect.any(Number), "zoom", "draw"]);
      expect(events.length).toBeGreaterThan(6);
      for (const [index, event] of events.entries())
        if (index > 3 && typeof event === "number") expect(events[index + 1]).toBe("zoom");
      chart.expectRows(1_001_000);
      bridge.destroy();
      now.mockRestore();
    });

    test("do not wait long for a view that takes its time", async () => {
      let clock = 1000;
      const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
      let ready = false;
      let draws = 0;
      const installedAt: number[] = [];
      const chart = rowChart({
        native_axis_domain_proposal: () => zoomed,
        prepare_native_scene_step: () => {
          clock += 10;
          return ready ? 0 : 2;
        },
        render: () => void draws++,
      });
      chart.onInstall = () => void installedAt.push(clock);
      try {
        const bridge = await initializedBridge(chart.native);
        const first = rowsInput(1000);
        await bridge.setRenderInput(first);
        installedAt.length = 0;
        const zoom = chart.afterInstall(2, () => bridge.axisDomainProposal(wheel));
        expect((await bridge.setRenderInput(moreRows(first, [1_000_000]))).status).toBe("ok");
        expect(draws).toBe(0);
        chart.expectRows(1_001_000);
        const pauses = installedAt.slice(1).map((at, index) => at - installedAt[index]!);
        expect(Math.max(...pauses)).toBeGreaterThanOrEqual(50);
        expect(Math.max(...pauses)).toBeLessThanOrEqual(70);
        ready = true;
        expect((await zoom).status).toBe("ok");
        expect(draws).toBe(1);
        bridge.destroy();
      } finally {
        now.mockRestore();
      }
    });

    test("stop at the slice that does not fit into the memory", async () => {
      let room = 300_000;
      const chart = rowChart({
        append_numeric_column: (fieldId, values) => {
          // The column before this one has taken the slice already.
          if (fieldId === "pressure" && chart.length(fieldId) + values.length > room) throw full;
          chart.append(fieldId, values);
        },
      });
      const bridge = await initializedBridge(chart.native);
      const first = rowsInput(1000);
      await bridge.setRenderInput(first);
      const second = moreRows(first, [600_000, 400_000]);
      expect(await bridge.setRenderInput(second)).toMatchObject({ status: "ok" });
      const kept = last(chart.installs());
      expect(kept).toBeGreaterThan(1000);
      expect(kept).toBeLessThanOrEqual(room);
      expect(chart.length("pressure")).toBe(kept);
      expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: kept } });

      // Later rows cannot follow the ones that are missing, even if they had room.
      room = Number.POSITIVE_INFINITY;
      expect(await bridge.setRenderInput(moreRows(second, [200_000]))).toMatchObject({ status: "ok" });
      expect(last(chart.installs())).toBe(kept);
      expect(chart.length("pressure")).toBe(kept);

      const other = rowsInput(2000);
      await bridge.setRenderInput(other);
      await bridge.setRenderInput(moreRows(other, [500_000]));
      chart.expectRows(502_000);
      expect((await bridge.render() as { value: object }).value).not.toHaveProperty("rowsInMemory");
      bridge.destroy();
    });

    test("go down to the rows that can be drawn when a slice is too much for that", async () => {
      const chart = rowChart({ native_rows_that_fit: () => 240_000 });
      chart.onInstall = (rows) => {
        if (rows > 250_000) throw full;
      };
      const bridge = await initializedBridge(chart.native);
      const first = rowsInput(1000);
      await bridge.setRenderInput(first);
      expect(await bridge.setRenderInput(moreRows(first, [1_000_000]))).toMatchObject({ status: "ok" });
      expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: 131_072 } });
      chart.expectRows(131_072);
      bridge.destroy();
    });

    test("keep the rows that the chart shows when a slice is too much", async () => {
      let restarts = 0;
      const chart = rowChart({
        native_rows_that_fit: () => 240_000,
        native_prepared_rows: () => last(chart.installs()),
        begin_source_replacement: () => void (restarts += 1),
      });
      chart.onInstall = (rows) => {
        if (rows > 450_000) throw full;
      };
      const bridge = await initializedBridge(chart.native);
      const first = rowsInput(1000);
      await bridge.setRenderInput(first);
      expect(await bridge.setRenderInput(moreRows(first, [1_000_000]))).toMatchObject({ status: "ok" });
      const shown = last(chart.installs());
      // The rows that fit by whole blocks would be fewer.
      expect(shown).toBeGreaterThan(131_072);
      expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: shown } });
      expect(chart.installs()).toEqual([...chart.installs()].sort((a, b) => a - b));
      chart.expectRows(shown);
      expect(restarts).toBe(0);
      bridge.destroy();
    });

    test("stop when a frame between two slices finds the memory full", async () => {
      const chart = rowChart({
        prepare_native_scene_step: () => {
          if (last(chart.installs()) > 150_000) throw full;
          return 0;
        },
      });
      const bridge = await initializedBridge(chart.native);
      const first = rowsInput(1000);
      await bridge.setRenderInput(first);
      const frame = chart.afterInstall(2, () => bridge.render());
      expect(await bridge.setRenderInput(moreRows(first, [1_000_000]))).toMatchObject({ status: "ok" });
      expect(await frame).toMatchObject({ status: "ok", value: { rowsInMemory: 131_072 } });
      expect(await bridge.render()).toMatchObject({ status: "ok", value: { rowsInMemory: 131_072 } });
      chart.expectRows(131_072);
      bridge.destroy();
    });

    test("make way for a newer input", async () => {
      const first = rowsInput(1000);
      const second = moreRows(first, [600_000, 400_000]);
      const moved: RendererInput = {
        ...second,
        axisDomains: {
          ...second.axisDomains,
          timeAxis: { ...second.axisDomains.timeAxis!, source: "fixed", domain: [5, 6] },
        },
      };
      for (const newer of [moreRows(second, [150_000]), moreRows(second, [7]), moved, rowsInput(500)]) {
        const chart = rowChart();
        const bridge = await initializedBridge(chart.native);
        await bridge.setRenderInput(first);
        const later = chart.afterInstall(2, () => bridge.setRenderInput(newer));
        expect((await bridge.setRenderInput(second)).status).toBe("ok");
        expect((await later).status).toBe("ok");
        chart.expectRows(newer.data.rowCount);
        expect(last(chart.installs())).toBe(newer.data.rowCount);
        expect(chart.lastDomains()).toEqual(newer.axisDomains);
        // The renderer knows what it has, so more rows still follow.
        await bridge.setRenderInput(moreRows(newer, [10, 200_000]));
        chart.expectRows(newer.data.rowCount + 200_010);
        expect((await bridge.render() as { value: object }).value).not.toHaveProperty("rowsInMemory");
        bridge.destroy();
      }
    });
  });

  test("reports native render frame stats", async () => {
    const chart = nativeChart({
      backend: () => "webgl",
      render: () => ({ path: "native-scene", lineSegments: 2 }),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());

    await expect(bridge.render()).resolves.toEqual({
      status: "ok",
      value: {
        rendered: true,
        stats: { backend: "webgl", path: "native-scene", lineSegments: 2 },
      },
    });
  });
});

function nativeChart(overrides: Partial<WasmKvickChart> = {}): WasmKvickChart {
  return {
    prepare_native_scene_step: () => 0,
    set_render_input: () => undefined,
    native_animate_reveal: () => false,
    native_finish_reveal: () => {},
    native_set_axis_navigation: () => false,
    native_idle_step: () => -1,
    native_commit_axis_domains: () => undefined,
    set_series_emphasis: () => undefined,
    set_series_styles: () => undefined,
    native_axis_ticks: () => ({ active: false }),
    native_resolved_axis_domains: () => ({}),
    native_axis_domain_proposal: () => ({ active: false }),
    native_preview_axis_domains: () => undefined,
    native_pick: () => ({ active: false }),
    native_navigate_pick: () => ({ active: false }),
    bind_stream_column: () => undefined,
    begin_source_replacement: () => undefined,
    native_rows_that_fit: () => 0,
    native_prepared_rows: () => 0,
    native_keep_values: () => undefined,
    reset_nullable_column: () => undefined,
    append_nullable_chunk: () => undefined,
    register_numeric_column: () => undefined,
    replace_numeric_column: () => undefined,
    append_numeric_column: () => undefined,
    register_range_column: () => undefined,
    replace_range_column: () => undefined,
    append_range_column: () => undefined,
    remove_column: () => undefined,
    apply_series_transforms: () => [],
    render: () => undefined,
    ...overrides,
  };
}

async function initializedBridge(
  chart: WasmKvickChart,
  options: Pick<WasmRendererBridgeOptions, "releaseSource"> = {},
) {
  const bridge = createWasmRendererBridge({
    ...options,
    loadWasm: async () => ({ create_chart_offscreen: async () => chart }),
  });
  await bridge.initialize(surface());
  return bridge;
}

/** The columns of these inputs only tell their rows, so that a missing or repeated one shows. */
function rowValues(fieldId: string, from: number, length: number): Float64Array {
  const values = new Float64Array(length);
  const sign = fieldId === "pressure" ? -1 : 1;
  for (let index = 0; index < length; index++) values[index] = sign * (from + index);
  return values;
}

function rowsInput(length: number): RendererInput {
  const input = rendererInput();
  return {
    ...input,
    data: normalizeChartData<Record<string, number>>({
      definition: input.definition,
      data: {
        time: rangeField({ start: 0, step: 1, length }),
        temperature: rowValues("temperature", 0, length),
        pressure: rowValues("pressure", 0, length),
      },
    }),
  };
}

/** The same data after some more appends, of which the renderer only sees the last state. */
function moreRows(input: RendererInput, lengths: readonly number[]): RendererInput {
  const from = input.data.rowCount;
  const rowCount = lengths.reduce((sum, length) => sum + length, from);
  const revision = input.data.revision + 1;
  const fields = new Map<string, NormalizedDataField>();
  for (const [fieldId, field] of input.data.fields) {
    if (field.kind === "range") {
      const change = { kind: "append" as const, baseRevision: field.revision, appendedLength: rowCount - from };
      fields.set(fieldId, { ...field, length: rowCount, revision: field.revision + 0.5, change });
    } else if (field.kind === "numeric") {
      let row = from;
      const chunks = lengths.map((length) => rowValues(fieldId, (row += length) - length, length));
      fields.set(fieldId, {
        kind: "numeric",
        chunks: [...field.chunks, ...chunks],
        length: rowCount,
        revision: field.revision + 0.5,
        history: field.history,
        change: { kind: "append", baseRevision: Number.NaN, chunks: chunks.slice(-1) },
        get values(): Float64Array {
          throw new Error("Nothing should join all chunks");
        },
      });
    }
  }
  return { ...input, data: { ...input.data, fields, rowCount, revision } };
}

type RowChart = {
  /** The rows of each installed input, and what a test adds. */
  readonly events: (number | string)[];
  onInstall: (rows: number) => void;
  readonly append: (fieldId: string, values: Float64Array) => void;
  readonly length: (fieldId: string) => number;
  readonly installs: () => readonly number[];
  readonly lastDomains: () => RendererInput["axisDomains"] | undefined;
  /** Does something in the pause after so many further inputs. */
  readonly afterInstall: <T>(count: number, action: () => Promise<T>) => Promise<T>;
  readonly expectRows: (count: number) => void;
  readonly native: WasmKvickChart;
};

/** A chart that keeps its columns and tells how many rows each input had. */
function rowChart(overrides: Partial<WasmKvickChart> = {}): RowChart {
  const columns = new Map<string, Float64Array[]>();
  const ranges = new Map<string, number>();
  const installed: number[] = [];
  const waiting: { installs: number; start: () => void }[] = [];
  let input: RendererInput | undefined;
  const replace = (fieldId: string, values: Float64Array) => {
    ranges.delete(fieldId);
    columns.set(fieldId, [values]);
  };
  const chart: RowChart = {
    events: [],
    onInstall: () => undefined,
    append: (fieldId, values) => void columns.get(fieldId)!.push(values),
    length: (fieldId) =>
      ranges.get(fieldId) ?? columns.get(fieldId)!.reduce((sum, values) => sum + values.length, 0),
    installs: () => installed,
    lastDomains: () => input?.axisDomains,
    afterInstall: (count, action) =>
      new Promise((resolve, reject) => {
        const start = () => void yieldToRendererInput().then(action).then(resolve, reject);
        waiting.push({ installs: installed.length + count, start });
      }),
    expectRows: (count) => {
      expect(ranges.get("time")).toBeGreaterThanOrEqual(count);
      for (const [fieldId, chunks] of columns) {
        let row = 0;
        const sign = fieldId === "pressure" ? -1 : 1;
        for (const values of chunks)
          for (const value of values) if (value !== sign * row++) throw new Error(`Wrong value in row ${row - 1}`);
        expect(row).toBe(count);
      }
    },
    native: nativeChart({
      register_numeric_column: replace,
      replace_numeric_column: replace,
      append_numeric_column: (fieldId, values) => chart.append(fieldId, values),
      native_keep_values: (fieldId, length) => {
        let left = length;
        const kept = columns.get(fieldId)!.map((values) => {
          const part = values.subarray(0, left);
          left -= part.length;
          return part;
        });
        columns.set(fieldId, kept);
      },
      register_range_column: (fieldId, _start, _step, length) => void ranges.set(fieldId, length),
      replace_range_column: (fieldId, _start, _step, length) => void ranges.set(fieldId, length),
      append_range_column: (fieldId, length) => void ranges.set(fieldId, ranges.get(fieldId)! + length),
      set_render_input: (next) => {
        const rows = (next as RendererInput).data.rowCount;
        for (const fieldId of ["time", "temperature", "pressure"])
          if (chart.length(fieldId) < rows) throw new Error(`Column ${fieldId} is too short`);
        chart.onInstall(rows);
        input = next as RendererInput;
        installed.push(rows);
        chart.events.push(rows);
        for (const { installs, start } of waiting) if (installs === installed.length) start();
      },
      ...overrides,
    }),
  };
  return chart;
}

function surface() {
  return {
    canvas: new FakeOffscreenCanvas() as unknown as OffscreenCanvas,
    width: 800,
    height: 400,
    devicePixelRatio: 1,
  };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function rendererInput(): RendererInput {
  const definition: RendererInput["definition"] = {
    axes: [
      {
        id: "timeAxis",
        dimension: "x",
        type: "time",
        side: "bottom",
        label: "Time",
        format: {},
        scale: { type: "time", clamp: false, reverse: false },
      },
      {
        id: "temperatureAxis",
        dimension: "y",
        type: "number",
        side: "left",
        format: {},
        scale: { type: "linear", clamp: false, reverse: false },
      },
      {
        id: "pressureAxis",
        dimension: "y",
        type: "number",
        side: "right",
        format: {},
        scale: { type: "linear", clamp: false, reverse: false },
      },
    ],
    panes: [
      {
        id: "main",
        xAxes: ["timeAxis"],
        yAxes: ["temperatureAxis", "pressureAxis"],
      },
    ],
    series: [
      {
        id: "temperature",
        type: "line",
        x: "time",
        xAxis: "timeAxis",
        y: "temperature",
        yAxis: "temperatureAxis",
        pane: "main",
      },
      {
        id: "pressure",
        type: "line",
        x: "time",
        xAxis: "timeAxis",
        y: "pressure",
        yAxis: "pressureAxis",
        pane: "main",
      },
    ],
  };
  const data = normalizeChartData<Record<string, number>>({
    definition,
    data: {
      time: new Float64Array([0, 1, 2]),
      temperature: new Float64Array([10, 20, 15]),
      pressure: new Float64Array([100, 120, 110]),
    },
  });
  return {
    definition,
    data,
    axisDomains: {
      timeAxis: {
        source: "data",
        domain: [0, 2],
        sourceDetail: "data",
        contributors: ["temperature", "pressure"],
      },
      temperatureAxis: {
        source: "data",
        domain: [10, 20],
        sourceDetail: "data",
        contributors: ["temperature"],
      },
      pressureAxis: {
        source: "data",
        domain: [100, 120],
        sourceDetail: "data",
        contributors: ["pressure"],
      },
    },
    seriesVisibility: {
      temperature: true,
      pressure: true,
    },
    seriesStyleOverrides: {},
    plotRects: [{ paneId: "main", x: 80, y: 40, width: 500, height: 260 }],
  };
}

function rangeRendererInput(length: number): RendererInput {
  const input = rendererInput();
  // The first values, then the last of them again and again.
  const column = (values: readonly number[]) =>
    Float64Array.from({ length }, (_, row) => values[row] ?? last(values));
  const temperature = column([10, 20, 15, 12, 16]);
  const pressure = column([100, 120, 110, 112, 116]);
  return {
    ...input,
    data: normalizeChartData<Record<string, number>>({
      definition: input.definition,
      data: {
        time: rangeField({ start: 0, step: 1, length }),
        temperature,
        pressure,
      },
    }),
    axisDomains: {
      ...input.axisDomains,
      timeAxis: {
        ...input.axisDomains.timeAxis,
        domain: [0, length - 1],
      },
    },
  };
}

function asAppendRendererInput(previous: RendererInput, next: RendererInput): RendererInput {
  const fields = new Map(next.data.fields);
  for (const [fieldId, nextField] of next.data.fields) {
    const previousField = previous.data.fields.get(fieldId);
    if (!previousField) {
      continue;
    }
    if (previousField.kind === "range" && nextField.kind === "range") {
      fields.set(fieldId, {
        ...nextField,
        change: {
          kind: "append",
          baseRevision: previousField.revision,
          appendedLength: nextField.length - previousField.length,
        },
      });
      continue;
    }
    if (previousField.kind === "numeric" && nextField.kind === "numeric") {
      const appended = nextField.values.slice(previousField.length);
      fields.set(fieldId, {
        ...nextField,
        chunks: [...previousField.chunks, appended],
        change: {
          kind: "append",
          baseRevision: previousField.revision,
          chunks: [appended],
        },
      });
    }
  }
  return {
    ...next,
    data: {
      ...next.data,
      fields,
    },
  };
}
