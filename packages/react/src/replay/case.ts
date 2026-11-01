import {
  chunkedNumericField,
  nullableNumericField,
  rangeField,
  residentNumericField,
  type ChartData,
  type ChartDefinitionInput,
  type KvickChartState,
} from "@kvickchart/core";
import type { StreamRequest } from "@kvickchart/wasm-renderer";
import type { ChartSurfaceProps } from "../chart.tsx";

export type ReplayEvent = {
  at: number;
  type: "move" | "leave" | "down" | "up" | "wheel" | "keyDown" | "keyUp";
  x?: number;
  y?: number;
  buttons?: number;
  button?: number;
  modifiers?: number;
  deltaX?: number;
  deltaY?: number;
  deltaMode?: number;
  clickCount?: number;
  key?: string;
  code?: string;
  repeat?: boolean;
};
export type ReplaySurface = Pick<
  ChartSurfaceProps,
  | "dragPan"
  | "dragPanMode"
  | "hoverMode"
  | "hoverScope"
  | "hoverTolerancePx"
  | "wheelZoom"
  | "wheelZoomMode"
  | "doubleClickReset"
  | "doubleClickResetMode"
  | "clickSelect"
>;
export type ReplaySnapshot<Row = any> = {
  /** Re-fetchable source descriptor; use --stream-file for an immutable offline fixture. */
  stream?: { id: string; request: Omit<StreamRequest, "id"> };
  data: ChartData<Row>;
  definition: ChartDefinitionInput<Row>;
  initialState?: Partial<KvickChartState>;
  surface: ReplaySurface;
  layout: {
    width: number;
    height: number;
    plots: {
      paneId: string;
      x: number;
      y: number;
      width: number;
      height: number;
    }[];
  };
};

/** Replay exports may be shared. Keep request credentials out of the fixture. */
export function redactReplayCredentials<
  T extends Pick<ReplaySnapshot, "stream">,
>(source: T): T {
  const copy = structuredClone(source);
  const headers = copy.stream?.request.init?.headers;
  if (headers) {
    for (const name of Object.keys(headers)) {
      if (
        ["authorization", "proxy-authorization", "cookie"].includes(
          name.toLowerCase(),
        )
      ) {
        delete headers[name];
      }
    }
  }
  return copy;
}
export type ReplayObservation = {
  rendered: boolean;
  domains: Record<string, readonly [number, number]>;
  hoverSeries: string[];
  selectedCount: number;
  lineSegments: number;
  coloredPixels?: number;
  pixelDigest?: string;
  earlyPixelDigest?: string;
  liveRenders?: number;
};
export type ReplayExpect = {
  rendered?: boolean;
  minLineSegments?: number;
  minColoredPixels?: number;
  pixelsUnchanged?: true;
  pixelsChanged?: true;
  pixelsStableAfterMs?: number;
  minLiveRenders?: number;
  domainsChanged?: string[];
  domains?: Record<
    string,
    { value: readonly [number, number]; tolerance: number }
  >;
  hoverSeries?: string[];
  selectedCount?: number;
  minRequests?: Record<string, number>;
};
export type ReplayBudgets = {
  dispatchP95Ms: number;
  workerTaskMaxMs?: number;
  mainTaskMaxMs?: number;
  inputFrameP95Ms?: number;
  inputFrameMaxMs?: number;
  chartFrameP95Ms?: number;
  chartFrameMaxMs?: number;
  requests?: Record<string, { p95Ms?: number; maxMs?: number }>;
};
export type ReplayCase = {
  schema: "kvickchart-replay/2";
  id: string;
  title: string;
  runs: ("correctness" | "performance")[];
  provenance: {
    kind: "recorded" | "reconstructed" | "authored";
    inferred: string[];
    [key: string]: unknown;
  };
  viewport: { width: number; height: number; deviceScaleFactor: number };
  fixture:
    | { kind: "snapshot"; snapshot: ReplaySnapshot }
    | {
        kind: "dense";
        mark?: "line" | "scatter";
        series: number;
        samples: number;
        width: number;
        height: number;
        nullable?: boolean;
      };
  phases: {
    name: string;
    events: ReplayEvent[];
    expect: ReplayExpect;
    observed?: ReplayObservation;
    budgets?: ReplayBudgets;
  }[];
  budgets: ReplayBudgets;
};
const typed = {
  Float64Array,
  Float32Array,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Uint32Array,
  Int8Array,
  Int16Array,
  Int32Array,
};
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
function swapByteOrder<T extends ArrayBufferLike>(
  bytes: Uint8Array<T>,
  width: number,
) {
  if (littleEndian || width === 1) return bytes;
  for (let i = 0; i < bytes.length; i += width)
    bytes.subarray(i, i + width).reverse();
  return bytes;
}
function encodeColumn(item: ArrayBufferView): string {
  const Type = typed[item.constructor.name as keyof typeof typed];
  if (!Type) throw new Error(`Unsupported buffer ${item.constructor.name}`);
  let bytes = new Uint8Array(item.buffer, item.byteOffset, item.byteLength);
  if (!littleEndian)
    bytes = swapByteOrder(bytes.slice(), Type.BYTES_PER_ELEMENT);
  const chunks: string[] = [];
  // Multiples of three avoid base64 padding between chunks. Avoid numeric
  // JSON arrays: they multiply memory use for real multi-million-point cases.
  for (let i = 0; i < bytes.length; i += 24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return chunks.join("");
}
export function stringifyReplay(value: unknown): string {
  return (
    JSON.stringify(
      value,
      (_key, item) => {
        if (typeof item === "function" || typeof item === "bigint")
          throw new Error("Replay snapshots must be serializable");
        if (ArrayBuffer.isView(item)) {
          if (!(item.constructor.name in typed))
            throw new Error(`Unsupported buffer ${item.constructor.name}`);
          return {
            $typed: item.constructor.name,
            base64: encodeColumn(item),
          };
        }
        if (typeof item === "number" && !Number.isFinite(item))
          return { $number: String(item) };
        return item;
      },
      2,
    ) + "\n"
  );
}
export function parseReplay(text: string): ReplayCase {
  const result = JSON.parse(text, (_key, item) => {
    if (item?.$number) {
      if (!["NaN", "Infinity", "-Infinity"].includes(item.$number))
        throw new Error("Invalid encoded number");
      return Number(item.$number);
    }
    if (item?.$typed) {
      const Type = typed[item.$typed as keyof typeof typed];
      if (
        !Object.prototype.hasOwnProperty.call(typed, item.$typed) ||
        !Type ||
        typeof item.base64 !== "string" ||
        item.base64.length % 4 !== 0 ||
        /[^A-Za-z0-9+/=]/.test(item.base64)
      )
        throw new Error("Invalid typed column");
      const decoded = atob(item.base64);
      if (decoded.length % Type.BYTES_PER_ELEMENT !== 0)
        throw new Error("Invalid typed column byte length");
      const bytes = new Uint8Array(decoded.length);
      for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
      return new Type(swapByteOrder(bytes, Type.BYTES_PER_ELEMENT).buffer);
    }
    if (item?.kind === "residentNumeric")
      return residentNumericField(item.source, item.length, item.domain);
    if (item?.kind === "range") return rangeField(item);
    if (item?.kind === "nullableNumeric")
      return nullableNumericField(item.chunks);
    if (item?.kind === "chunkedNumeric")
      return chunkedNumericField(item.chunks);
    return item;
  });
  validateReplayCase(result);
  return result;
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid replay: ${message}`);
}
const positive = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v > 0;
export function validateReplayCase(value: ReplayCase): void {
  check(
    value?.schema === "kvickchart-replay/2",
    "schema must be kvickchart-replay/2",
  );
  check(
    typeof value.id === "string" && /^[a-z0-9][a-z0-9-]*$/.test(value.id),
    "id must be a filename-safe slug",
  );
  check(
    typeof value.title === "string" && value.title.length,
    "title required",
  );
  check(
    Array.isArray(value.runs) &&
      value.runs.length &&
      value.runs.every((r) => ["correctness", "performance"].includes(r)),
    "runs required",
  );
  check(
    ["recorded", "reconstructed", "authored"].includes(
      value.provenance?.kind,
    ) && Array.isArray(value.provenance?.inferred),
    "provenance required",
  );
  check(
    [value.viewport?.width, value.viewport?.height].every(
      (v) => Number.isInteger(v) && v > 0 && v <= 10000,
    ) && positive(value.viewport?.deviceScaleFactor),
    "viewport invalid",
  );
  check(
    value.fixture && ["snapshot", "dense"].includes(value.fixture.kind),
    "fixture required",
  );
  if (value.fixture.kind === "dense") {
    check(value.fixture.mark === undefined || ["line", "scatter"].includes(value.fixture.mark), "dense fixture mark invalid");
    check(
      [
        value.fixture.series,
        value.fixture.samples,
        value.fixture.width,
        value.fixture.height,
      ].every((v) => positive(v) && Number.isInteger(v)),
      "dense fixture dimensions invalid",
    );
    check(
      value.fixture.nullable === undefined ||
        typeof value.fixture.nullable === "boolean",
      "nullable fixture flag must be boolean",
    );
  } else {
    const s = value.fixture.snapshot;
    check(
      s?.data &&
        s.definition?.axes?.length &&
        s.definition?.panes?.length &&
        s.surface &&
        s.layout?.plots?.length,
      "snapshot requires data, definition, surface and layout",
    );
    check(
      positive(s.layout.width) && positive(s.layout.height),
      "canvas size invalid",
    );
    check(
      s.layout.plots.every(
        (p) =>
          typeof p.paneId === "string" &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.y) &&
          positive(p.width) &&
          positive(p.height),
      ),
      "plot bounds invalid",
    );
  }
  check(Array.isArray(value.phases) && value.phases.length, "phases required");
  const names = new Set<string>();
  let buttons = 0;
  const keys = new Set<string>();
  for (const phase of value.phases) {
    check(
      typeof phase.name === "string" && phase.name && !names.has(phase.name),
      "phase names must be nonempty and unique",
    );
    names.add(phase.name);
    check(
      Array.isArray(phase.events) && phase.events.length,
      "phase inputs required",
    );
    let at = 0;
    for (const event of phase.events) {
      check(
        Number.isFinite(event.at) && event.at >= at,
        "timestamps must be finite, nonnegative and ordered",
      );
      at = event.at;
      check(
        ["move", "leave", "down", "up", "wheel", "keyDown", "keyUp"].includes(
          event.type,
        ),
        `unsupported input ${event.type}`,
      );
      check(
        Number.isInteger(event.modifiers ?? 0) &&
          (event.modifiers ?? 0) >= 0 &&
          (event.modifiers ?? 0) <= 15,
        "invalid modifiers",
      );
      if (event.type === "keyDown" || event.type === "keyUp") {
        check(
          typeof event.key === "string" &&
            event.key &&
            typeof event.code === "string",
          "key and code required",
        );
        if (event.type === "keyDown") keys.add(event.code!);
        else {
          check(keys.has(event.code!), "key up without down");
          keys.delete(event.code!);
        }
      } else {
        check(
          Number.isFinite(event.x) && Number.isFinite(event.y),
          "coordinates required",
        );
        if (event.type === "down" || event.type === "up") {
          check(
            Number.isInteger(event.button) &&
              event.button! >= 0 &&
              event.button! <= 4,
            "mouse button invalid",
          );
          const mask = [1, 4, 2, 8, 16][event.button!];
          if (event.type === "down") {
            check(!(buttons & mask), "duplicate mouse down");
            buttons |= mask;
          } else {
            check(buttons & mask, "mouse up without down");
            buttons &= ~mask;
          }
        }
        check(
          (event.buttons ?? 0) === buttons,
          "mouse button state does not match gesture",
        );
        if (event.type === "wheel")
          check(
            Number.isFinite(event.deltaX) &&
              Number.isFinite(event.deltaY) &&
              event.deltaMode === 0,
            "wheel requires pixel deltas; convert other units explicitly",
          );
      }
    }
    check(
      phase.expect && Object.keys(phase.expect).length,
      "expected outcomes required",
    );
    for (const key of Object.keys(phase.expect))
      check(
        [
          "rendered",
          "minLineSegments",
          "minColoredPixels",
          "pixelsUnchanged",
          "pixelsChanged",
          "pixelsStableAfterMs",
          "minLiveRenders",
          "domainsChanged",
          "domains",
          "hoverSeries",
          "selectedCount",
          "minRequests",
        ].includes(key),
        `unknown expectation ${key}`,
      );
    check(
      phase.expect.rendered === undefined ||
        typeof phase.expect.rendered === "boolean",
      "rendered expectation must be boolean",
    );
    check(
      phase.expect.pixelsUnchanged === undefined ||
        phase.expect.pixelsUnchanged === true,
      "pixelsUnchanged must be true when specified",
    );
    check(
      phase.expect.pixelsChanged === undefined ||
        phase.expect.pixelsChanged === true,
      "pixelsChanged must be true when specified",
    );
    check(
      !(phase.expect.pixelsChanged && phase.expect.pixelsUnchanged),
      "contradictory pixel expectations",
    );
    for (const n of [
      phase.expect.pixelsStableAfterMs,
      phase.expect.minLineSegments,
      phase.expect.minColoredPixels,
      phase.expect.minLiveRenders,
      phase.expect.selectedCount,
      ...Object.values(phase.expect.minRequests ?? {}),
    ])
      check(
        n === undefined || (Number.isInteger(n) && n >= 0),
        "expected counts must be nonnegative integers",
      );
    for (const list of [phase.expect.domainsChanged, phase.expect.hoverSeries])
      check(
        list === undefined ||
          (Array.isArray(list) && list.every((id) => typeof id === "string")),
        "expected axis/series IDs must be arrays of strings",
      );
    for (const domain of Object.values(phase.expect.domains ?? {}))
      check(
        domain.value?.length === 2 &&
          domain.value.every(Number.isFinite) &&
          Number.isFinite(domain.tolerance) &&
          domain.tolerance >= 0,
        "invalid expected domain/tolerance",
      );
  }
  check(buttons === 0 && keys.size === 0, "replay ends with held input");
  if (value.runs.includes("performance"))
    check(
      [value.budgets, ...value.phases.map((p) => p.budgets)].some(
        (b) =>
          b &&
          (b.workerTaskMaxMs !== undefined ||
            b.mainTaskMaxMs !== undefined ||
            b.inputFrameP95Ms !== undefined ||
            b.inputFrameMaxMs !== undefined ||
            b.chartFrameP95Ms !== undefined ||
            b.chartFrameMaxMs !== undefined ||
            Object.keys(b.requests ?? {}).length > 0),
      ),
      "performance cases require a request, task, or input frame budget",
    );
  for (const budget of [
    value.budgets,
    ...value.phases.map((p) => p.budgets).filter(Boolean),
  ] as ReplayBudgets[]) {
    check(budget && positive(budget.dispatchP95Ms), "dispatch budget required");
    for (const key of Object.keys(budget))
      check(
        [
          "dispatchP95Ms",
          "workerTaskMaxMs",
          "mainTaskMaxMs",
          "inputFrameP95Ms",
          "inputFrameMaxMs",
          "chartFrameP95Ms",
          "chartFrameMaxMs",
          "requests",
        ].includes(key),
        `unknown budget ${key}`,
      );
    for (const request of Object.values(budget.requests ?? {}))
      check(
        Object.keys(request).length &&
          Object.keys(request).every((k) => ["p95Ms", "maxMs"].includes(k)),
        "unknown or empty request budget",
      );
    for (const max of [
      budget.workerTaskMaxMs,
      budget.mainTaskMaxMs,
      budget.inputFrameP95Ms,
      budget.inputFrameMaxMs,
      budget.chartFrameP95Ms,
      budget.chartFrameMaxMs,
      ...Object.values(budget.requests ?? {}).flatMap((r) => [
        r.p95Ms,
        r.maxMs,
      ]),
    ])
      check(
        max === undefined || positive(max),
        "budgets must be positive finite numbers",
      );
  }
}
export function assertReplayObservation(
  expected: ReplayExpect,
  actual: ReplayObservation,
  initial: ReplayObservation,
  requests: Record<string, { count: number }> = {},
): string[] {
  const errors: string[] = [];
  if (expected.rendered !== undefined && actual.rendered !== expected.rendered)
    errors.push(
      `rendered: expected ${expected.rendered}, got ${actual.rendered}`,
    );
  if (
    expected.minLineSegments !== undefined &&
    actual.lineSegments < expected.minLineSegments
  )
    errors.push(
      `line segments: expected >= ${expected.minLineSegments}, got ${actual.lineSegments}`,
    );
  if (
    expected.minColoredPixels !== undefined &&
    (actual.coloredPixels === undefined ||
      actual.coloredPixels < expected.minColoredPixels)
  )
    errors.push(
      `colored pixels: expected >= ${expected.minColoredPixels}, got ${actual.coloredPixels ?? "missing"}`,
    );
  if (
    expected.minLiveRenders !== undefined &&
    (actual.liveRenders === undefined ||
      actual.liveRenders < expected.minLiveRenders)
  )
    errors.push(
      `live renders: expected >= ${expected.minLiveRenders}, got ${actual.liveRenders ?? "missing"}`,
    );
  if (
    expected.pixelsUnchanged &&
    (!actual.pixelDigest ||
      !initial.pixelDigest ||
      actual.pixelDigest !== initial.pixelDigest)
  )
    errors.push(
      "chart pixels changed since the previous checkpoint (or pixel measurement is missing)",
    );
  if (
    expected.pixelsChanged &&
    (!actual.pixelDigest ||
      !initial.pixelDigest ||
      actual.pixelDigest === initial.pixelDigest)
  )
    errors.push(
      "chart pixels did not change since the previous checkpoint (or pixel measurement is missing)",
    );
  if (
    expected.pixelsStableAfterMs !== undefined &&
    (!actual.earlyPixelDigest || actual.earlyPixelDigest !== actual.pixelDigest)
  )
    errors.push(
      `chart pixels changed after ${expected.pixelsStableAfterMs} ms (or early pixel measurement is missing)`,
    );
  for (const axis of expected.domainsChanged ?? []) {
    if (
      !actual.domains[axis] ||
      !initial.domains[axis] ||
      actual.domains[axis].every((v, i) => v === initial.domains[axis][i])
    )
      errors.push(`domain ${axis} did not change`);
  }
  for (const [axis, domain] of Object.entries(expected.domains ?? {}))
    if (
      !actual.domains[axis] ||
      domain.value.some(
        (v, i) => Math.abs(actual.domains[axis][i] - v) > domain.tolerance,
      )
    )
      errors.push(
        `domain ${axis}: expected ${JSON.stringify(domain)}, got ${JSON.stringify(actual.domains[axis])}`,
      );
  if (
    expected.hoverSeries &&
    JSON.stringify([...expected.hoverSeries].sort()) !==
      JSON.stringify([...actual.hoverSeries].sort())
  )
    errors.push(
      `hover series: expected ${expected.hoverSeries}, got ${actual.hoverSeries}`,
    );
  if (
    expected.selectedCount !== undefined &&
    expected.selectedCount !== actual.selectedCount
  )
    errors.push(
      `selection count: expected ${expected.selectedCount}, got ${actual.selectedCount}`,
    );
  for (const [type, min] of Object.entries(expected.minRequests ?? {}))
    if ((requests[type]?.count ?? 0) < min)
      errors.push(
        `${type}: expected >= ${min} requests, got ${requests[type]?.count ?? 0}`,
      );
  return errors;
}
