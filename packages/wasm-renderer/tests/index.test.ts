import { afterEach, beforeEach, describe, expect, test } from "vitest";

import {
  normalizeChartData,
  rangeField,
  type RendererInput,
  type RendererPickRequest,
} from "@kvickchart/core";
import {
  createWorkerWasmRendererBridge,
  createWasmRendererBridge,
  type WasmKvickChart,
  type WasmRendererWorkerLike,
} from "../src/index";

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

  postMessage(message: unknown, transfer?: readonly Transferable[] | StructuredSerializeOptions): void {
    this.messages.push({ message, transfer });
  }

  terminate(): void {
    this.terminated = true;
  }

  respond(id: number, result: unknown): void {
    this.onmessage?.call(this as unknown as Worker, {
      data: { id, result },
    } as MessageEvent);
  }
}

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
      expect(String(result.error.cause)).toContain("set_render_input");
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
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });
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

  test("worker bridge keeps unchanged numeric columns resident across render input updates", async () => {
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
    const secondInput = secondRequest.payload as RendererInput;
    const secondTemperature = secondInput.data.fields.get("temperature");
    expect(secondTemperature).toMatchObject({ kind: "numeric", length: 3, sync: "none" });
    expect(worker.messages[2]?.transfer).toEqual([]);
    worker.respond(secondRequest.id, { status: "ok", value: undefined });
    await expect(secondUpdate).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
  });

  test("worker bridge sends live series colors without renderer input or column payloads", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({ status: "ok", value: undefined });

    const inputUpdate = bridge.setRenderInput(rendererInput());
    const inputRequest = worker.messages[1]?.message as RendererWorkerRequest;
    worker.respond(inputRequest.id, { status: "ok", value: undefined });
    await expect(inputUpdate).resolves.toEqual({ status: "ok", value: undefined });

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
    await expect(styleUpdate).resolves.toEqual({ status: "ok", value: undefined });

    expect(worker.messages.filter(({ message }) =>
      (message as RendererWorkerRequest).type === "setRenderInput"
    )).toHaveLength(1);
  });

  test("worker bridge sends transient series emphasis without data payloads", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({ createWorker: () => worker });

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

  test("worker bridge coalesces waiting render inputs without skipping delta bases", async () => {
    const worker = new FakeRendererWorker();
    const bridge = createWorkerWasmRendererBridge({
      createWorker: () => worker,
    });
    const input = rendererInput();

    const initialization = bridge.initialize(surface());
    const initializeRequest = worker.messages[0]?.message as RendererWorkerRequest;
    worker.respond(initializeRequest.id, { status: "ok", value: undefined });
    await expect(initialization).resolves.toEqual({ status: "ok", value: undefined });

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
    await expect(firstUpdate).resolves.toEqual({ status: "ok", value: undefined });
    await flushPromises();

    expect(worker.messages).toHaveLength(3);
    const coalescedRequest = worker.messages[2]?.message as RendererWorkerRequest;
    expect(coalescedRequest).toMatchObject({ type: "setRenderInput", revision: 2 });
    expect((coalescedRequest.payload as RendererInput).axisDomains.timeAxis?.domain).toEqual([
      0.5,
      1.5,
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
          { id: "timeAxis", dimension: "x", type: "time", side: "bottom", label: "Time" },
          { id: "temperatureAxis", dimension: "y", type: "number", side: "left" },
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
    const nativeInput = (operations[3] as {
      readonly input: { readonly axes: readonly { readonly scale: unknown }[] };
    }).input;
    expect(nativeInput.axes.map((axis) => axis.scale)).toEqual([
      { type: "time", clamp: false, reverse: false },
      { type: "linear", clamp: false, reverse: false },
      { type: "linear", clamp: false, reverse: false },
    ]);
  });

  test("appends renderer data columns when normalized fields grow by prefix", async () => {
    const operations: unknown[] = [];
    const chart = nativeChart({
      register_numeric_column: (fieldId, values) => {
        operations.push({ type: "register_numeric", fieldId, values: Array.from(values) });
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
        operations.push({ type: "register_range", fieldId, start, step, length });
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
      { type: "append_numeric", fieldId: "temperature", values: [12, 16], tight: true },
      { type: "append_numeric", fieldId: "pressure", values: [112, 116], tight: true },
      { type: "set_render_input" },
    ]);
  });

  test("replaces renderer data columns when normalized values change in place", async () => {
    const operations: unknown[] = [];
    const chart = nativeChart({
      register_numeric_column: (fieldId, values) => {
        operations.push({ type: "register_numeric", fieldId, values: Array.from(values) });
      },
      replace_numeric_column: (fieldId, values) => {
        operations.push({ type: "replace_numeric", fieldId, values: Array.from(values) });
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
                transforms: [
                  { type: "filter", field: "y", operator: "gte", value: 15 },
                ],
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
      readonly data: { readonly fields: readonly { readonly fieldId: string }[] };
      readonly series: readonly { readonly id: string; readonly x: string; readonly y: string; readonly length: number }[];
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
      bridge.axisTicks({ paneId: "main", axisId: "temperatureAxis", tickCount: 4 }),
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

  test("forwards native pixel pan previews and reports frame stats", async () => {
    const calls: unknown[] = [];
    const chart = nativeChart({
      native_preview_pan_to_pixels: (paneId, dx, dy) => {
        calls.push({ paneId, dx, dy });
      },
      last_frame_stats: () => ({ path: "native-scene", lineSegments: 2 }),
    });
    const bridge = createWasmRendererBridge({
      loadWasm: async () => ({
        create_chart_offscreen: async () => chart,
      }),
    });

    await bridge.initialize(surface());

    await expect(
      bridge.previewPanToPixels({ paneId: "main", dx: 24, dy: -12 }),
    ).resolves.toEqual({
      status: "ok",
      value: {
        rendered: true,
        stats: { path: "native-scene", lineSegments: 2 },
      },
    });
    expect(calls).toEqual([{ paneId: "main", dx: 24, dy: -12 }]);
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

    await expect(
      bridge.pick({ x: 200, y: 120, mode: "x", scope: "axis" }),
    ).resolves.toEqual({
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
    set_render_input: () => undefined,
    set_series_emphasis: () => undefined,
    set_series_styles: () => undefined,
    native_axis_ticks: () => ({ active: false }),
    native_resolved_axis_domains: () => ({}),
    native_axis_domain_proposal: () => ({ active: false }),
    native_preview_axis_domains: () => undefined,
    native_preview_pan_to_pixels: () => undefined,
    native_pick: () => ({ active: false }),
    native_navigate_pick: () => ({ active: false }),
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
          scale: { type: "time", clamp: false, reverse: false },
        },
        {
          id: "temperatureAxis",
          dimension: "y",
          type: "number",
          side: "left",
          scale: { type: "linear", clamp: false, reverse: false },
        },
        {
          id: "pressureAxis",
          dimension: "y",
          type: "number",
          side: "right",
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

function rangeRendererInput(length: 3 | 5): RendererInput {
  const input = rendererInput();
  const temperature =
    length === 3
      ? new Float64Array([10, 20, 15])
      : new Float64Array([10, 20, 15, 12, 16]);
  const pressure =
    length === 3
      ? new Float64Array([100, 120, 110])
      : new Float64Array([100, 120, 110, 112, 116]);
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

function asAppendRendererInput(
  previous: RendererInput,
  next: RendererInput,
): RendererInput {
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
