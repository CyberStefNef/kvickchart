import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseReplay,
  redactReplayCredentials,
  stringifyReplay,
  validateReplayCase,
  assertReplayObservation,
} from "./support/case.ts";
import {
  rangeField,
  residentNumericField,
  nullableNumericField,
  chunkedNumericField,
  normalizeChartData,
} from "../../packages/core/dist/index.js";
import { checkBudgets, chartFrameIntervals, countLiveRenders, mouseCommand } from "./metrics.mjs";

test("held-gesture correctness waits for refinement without extending performance acceptance", () => {
  const requests = [
    { type: "render", end: 1500 },
    { type: "render", end: 1700, error: "failed" },
    { type: "axisTicks", end: 1800 },
    { type: "render", end: 2500 },
  ];
  const held = [{ type: "down", buttons: 1 }, { type: "move", buttons: 1 }];
  assert.equal(countLiveRenders(requests, held, false, 1000, 2000), 1);
  assert.equal(countLiveRenders(requests, held, true, 1000, 2000), 0);
  const released = [...held, { type: "up", buttons: 0 }];
  assert.equal(countLiveRenders(requests, released, false, 1000, 2000), 0);
});
const fixture = () =>
  parseReplay(
    readFileSync(
      new URL("./cases/raw-sensor-zoom-smoke.replay.json", import.meta.url),
      "utf8",
    ),
  );
test("round trips ranges, packed missing samples, chunks, and nonfinite columns", () => {
  const original = fixture();
  original.fixture = {
    kind: "snapshot",
    snapshot: {
      data: {
        x: rangeField({ start: 0, step: 1, length: 3 }),
        y: nullableNumericField([
          {
            length: 3,
            presence: new Uint8Array([5]),
            values: new Float64Array([2, 3]),
          },
        ]),
        z: chunkedNumericField([new Float64Array([NaN, Infinity, -Infinity])]),
      },
      definition: {
        axes: [
          { id: "x", dimension: "x" },
          { id: "y", dimension: "y" },
        ],
        panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
        series: [
          {
            id: "signal",
            type: "line",
            x: "x",
            y: "y",
            xAxis: "x",
            yAxis: "y",
            pane: "main",
          },
        ],
      },
      surface: {},
      layout: {
        width: 600,
        height: 400,
        plots: [{ paneId: "main", x: 50, y: 30, width: 500, height: 300 }],
      },
    },
  };
  const copy = parseReplay(stringifyReplay(original));
  assert.equal(copy.fixture.snapshot.data.x.step, 1);
  assert.deepEqual(
    copy.fixture.snapshot.data.y.chunks[0].presence,
    new Uint8Array([5]),
  );
  assert.ok(Number.isNaN(copy.fixture.snapshot.data.z.chunks[0][0]));
  assert.equal(copy.fixture.snapshot.data.z.chunks[0][1], Infinity);
  const data = normalizeChartData(copy.fixture.snapshot);
  assert.equal(data.fields.get("x").kind, "range");
  assert.equal(data.fields.get("y").kind, "nullableNumeric");
});
test("round trips resident handles and a stream request without observation arrays", () => {
  const original = fixture();
  const data = {x: rangeField({start: 0, step: 1, length: 1_000_000}), y: residentNumericField({id: "source", column: 0}, 1_000_000, [0, 100])};
  original.fixture = {kind: "snapshot", snapshot: {
    data, stream: {id: "source", request: {url: "http://localhost/source.columns"}},
    definition: {axes: [{id: "x", dimension: "x"}, {id: "y", dimension: "y"}], panes: [{id: "main", xAxes: ["x"], yAxes: ["y"]}], series: [{id: "signal", type: "line", pane: "main", x: "x", xAxis: "x", y: "y", yAxis: "y"}]},
    surface: {}, layout: {width: 600, height: 400, plots: [{paneId: "main", x: 50, y: 30, width: 500, height: 300}]}
  }};
  const encoded = stringifyReplay(original);
  const decoded = parseReplay(encoded);
  assert.deepEqual(decoded.fixture.snapshot.data.y.source, data.y.source);
  assert.equal(normalizeChartData(decoded.fixture.snapshot).fields.get("y").length, 1_000_000);
  assert.ok(!encoded.includes('"$typed"'));
});
test("rejects broken gestures, mistyped assertions, old schemas, unknown inputs and nonpixel wheels", () => {
  for (const change of [
    (c) => (c.schema = "kvickchart-interactions/1"),
    (c) => (c.schema = "kvickchart-replay/1"),
    (c) => (c.phases[0].events[0].type = "cancel"),
    (c) => (c.phases[0].events[0].at = -1),
    (c) => (c.phases[0].expect.typo = true),
    (c) => (c.phases[0].events.find((e) => e.type === "wheel").deltaMode = 1),
    (c) =>
      (c.phases[0].events = c.phases[0].events.filter((e) => e.type !== "up")),
  ]) {
    const c = fixture();
    change(c);
    assert.throws(() => validateReplayCase(c));
  }
});
test("semantic assertions detect wrong zoom, hover, selection and missing worker work", () => {
  const initial = {
    rendered: true,
    domains: { time: [0, 100] },
    hoverSeries: [],
    selectedCount: 0,
    lineSegments: 10,
  };
  const expected = {
    domainsChanged: ["time"],
    domains: { time: { value: [20, 80], tolerance: 0.01 } },
    hoverSeries: ["signal-0"],
    selectedCount: 1,
    minRequests: { render: 1 },
  };
  assert.equal(
    assertReplayObservation(expected, initial, initial, {}).length,
    5,
  );
  assert.deepEqual(
    assertReplayObservation(
      expected,
      {
        ...initial,
        domains: { time: [20, 80] },
        hoverSeries: ["signal-0"],
        selectedCount: 1,
      },
      initial,
      { render: { count: 1 } },
    ),
    [],
  );
});
test("performance limits fail closed when metrics are absent and stay out of correctness", () => {
  const limits = {
    dispatchP95Ms: 25,
    workerTaskMaxMs: 50,
    requests: { pick: { p95Ms: 10 } },
  };
  const metrics = { dispatch: { p95: 1 }, requests: {}, tasks: {} };
  assert.equal(checkBudgets(limits, metrics, true).length, 2);
  assert.deepEqual(checkBudgets(limits, metrics, false), []);
  assert.equal(
    checkBudgets(limits, { ...metrics, dispatch: { p95: 30 } }, false).length,
    0,
  );
  assert.match(
    checkBudgets(limits, { ...metrics, dispatch: { p95: 30 } }, true)[0],
    /input cadence invalid/,
  );
});
test("maps normalized coordinates and preserves actual double click and modifier decisions", () => {
  const result = mouseCommand(
    {
      type: "down",
      x: 0.5,
      y: 0.25,
      buttons: 1,
      button: 0,
      clickCount: 2,
      modifiers: 8,
    },
    { x: 10, y: 20, width: 800, height: 400 },
  );
  assert.deepEqual(result.params, {
    type: "mousePressed",
    x: 410,
    y: 120,
    buttons: 1,
    button: "left",
    clickCount: 2,
    modifiers: 8,
  });
});

test("pixel expectations fail on blank screenshots and missing measurements", () => {
  const observation = {
    rendered: true,
    domains: {},
    hoverSeries: [],
    selectedCount: 0,
    lineSegments: 1000,
  };
  for (const coloredPixels of [undefined, 0, 499])
    assert.equal(
      assertReplayObservation(
        { minColoredPixels: 500 },
        { ...observation, coloredPixels },
        observation,
      ).length,
      1,
    );
  assert.deepEqual(
    assertReplayObservation(
      { minColoredPixels: 500 },
      { ...observation, coloredPixels: 501 },
      observation,
    ),
    [],
  );
});

test("checkpoints can inspect a held drag but the complete replay must release it", () => {
  const replay = fixture();
  const down = { type: "down", at: 0, x: 0.6, y: 0.5, button: 0, buttons: 1 };
  const move = { type: "move", at: 100, x: 0.2, y: 0.5, buttons: 1 };
  const up = { type: "up", at: 0, x: 0.2, y: 0.5, button: 0, buttons: 0 };
  replay.phases = [
    {
      name: "held",
      events: [down, move],
      expect: { domainsChanged: ["time"], minRequests: { render: 1 } },
    },
    { name: "released", events: [up], expect: { rendered: true } },
  ];
  assert.doesNotThrow(() => validateReplayCase(replay));
  replay.phases.pop();
  assert.throws(() => validateReplayCase(replay), /ends with held input/);
});

test("release stability compares measured pixels and fails closed when missing", () => {
  const initial = {
    rendered: true,
    domains: {},
    hoverSeries: [],
    selectedCount: 0,
    lineSegments: 1,
    pixelDigest: "before",
  };
  assert.deepEqual(
    assertReplayObservation({ pixelsUnchanged: true }, initial, initial),
    [],
  );
  assert.equal(
    assertReplayObservation(
      { pixelsUnchanged: true },
      { ...initial, pixelDigest: "after" },
      initial,
    ).length,
    1,
  );
  assert.equal(
    assertReplayObservation(
      { pixelsUnchanged: true },
      { ...initial, pixelDigest: undefined },
      initial,
    ).length,
    1,
  );
});

test("live geometry checks require a completed render before the last input", () => {
  const initial = {
    rendered: true,
    domains: {},
    hoverSeries: [],
    selectedCount: 0,
    lineSegments: 1,
  };
  assert.equal(
    assertReplayObservation({ minLiveRenders: 1 }, initial, initial).length,
    1,
  );
  assert.equal(
    assertReplayObservation(
      { minLiveRenders: 1 },
      { ...initial, liveRenders: 0 },
      initial,
    ).length,
    1,
  );
  assert.deepEqual(
    assertReplayObservation(
      { minLiveRenders: 1 },
      { ...initial, liveRenders: 1 },
      initial,
    ),
    [],
  );
});

test("binary replay columns preserve subarray offsets and reject malformed byte payloads", () => {
  const bytes = new Float64Array([
    999,
    -0,
    Number.NaN,
    Infinity,
    -Infinity,
    1e-200,
    999,
  ]);
  const encoded = JSON.parse(stringifyReplay({ column: bytes.subarray(1, 6) }));
  assert.equal(
    encoded.column.base64,
    Buffer.from(bytes.buffer, 8, 40).toString("base64"),
  );
  assert.equal(encoded.column.values, undefined);
  const c = fixture();
  c.extra = { $typed: "Float64Array", base64: "AA==" };
  assert.throws(() => parseReplay(JSON.stringify(c)), /byte length/);
  c.extra.base64 = "garbage!";
  assert.throws(() => parseReplay(JSON.stringify(c)), /typed column/);
  c.extra = { $typed: "Float64Array", values: [1, 2] };
  assert.throws(() => parseReplay(JSON.stringify(c)), /typed column/);
});

test("settling checks compare early pixels and fail closed when the sample is missing", () => {
  const state = {
    rendered: true,
    domains: {},
    hoverSeries: [],
    selectedCount: 0,
    lineSegments: 10,
    pixelDigest: "final",
  };
  const expected = { pixelsStableAfterMs: 100 };
  assert.equal(assertReplayObservation(expected, state, state, {}).length, 1);
  assert.equal(
    assertReplayObservation(
      expected,
      { ...state, earlyPixelDigest: "old-window" },
      state,
      {},
    ).length,
    1,
  );
  assert.deepEqual(
    assertReplayObservation(
      expected,
      { ...state, earlyPixelDigest: "final" },
      state,
      {},
    ),
    [],
  );
});

test("input frame budgets catch stutter with fast requests and reject missing samples", () => {
  const budget = {
    dispatchP95Ms: 25,
    inputFrameP95Ms: 35,
    inputFrameMaxMs: 75,
  };
  const metrics = {
    dispatch: { p95: 1 },
    requests: {},
    inputFrameIntervals: { count: 30, p95: 16.7, max: 50 },
  };
  assert.deepEqual(checkBudgets(budget, metrics, true), []);
  assert.equal(
    checkBudgets(
      budget,
      { ...metrics, inputFrameIntervals: { count: 30, p95: 100, max: 200 } },
      true,
    ).length,
    2,
  );
  assert.equal(
    checkBudgets(
      budget,
      { ...metrics, inputFrameIntervals: { count: 0 } },
      true,
    ).length,
    2,
  );
  assert.equal(
    checkBudgets(budget, { ...metrics, inputFrameIntervals: undefined }, true)
      .length,
    2,
  );
  assert.deepEqual(
    checkBudgets(budget, { ...metrics, inputFrameIntervals: undefined }, false),
    [],
  );
});

test("chart cadence detects stale GPU content while browser animation frames remain fast", () => {
  const events = [1000, 17000, 217000].map((ts) => ({
    name: "kvickchart:frame-completed",
    ts,
  }));
  const actual = chartFrameIntervals(events, 0, 240000);
  assert.equal(actual.completedFrames, 3);
  assert.equal(actual.max, 200);
  const metrics = {
    dispatch: { p95: 1 },
    requests: {},
    inputFrameIntervals: { count: 15, p95: 16.7, max: 16.7 },
    chartFrameIntervals: actual,
  };
  const budgets = {
    dispatchP95Ms: 25,
    chartFrameP95Ms: 35,
    chartFrameMaxMs: 75,
  };
  assert.equal(checkBudgets(budgets, metrics, true).length, 2);
  assert.equal(
    checkBudgets(
      budgets,
      { ...metrics, chartFrameIntervals: chartFrameIntervals([], 0, 240000) },
      true,
    ).length,
    2,
  );
});

test("moving-chart assertions reject frozen images and missing samples", () => {
  const before = {
    rendered: true,
    domains: {},
    hoverSeries: [],
    selectedCount: 0,
    lineSegments: 1,
    pixelDigest: "before",
  };
  assert.deepEqual(
    assertReplayObservation(
      { pixelsChanged: true },
      { ...before, pixelDigest: "after" },
      before,
    ),
    [],
  );
  assert.equal(
    assertReplayObservation({ pixelsChanged: true }, before, before).length,
    1,
  );
  assert.equal(
    assertReplayObservation(
      { pixelsChanged: true },
      { ...before, pixelDigest: undefined },
      before,
    ).length,
    1,
  );
});

test("replay snapshots redact credential headers without modifying the request", () => {
  const source = { stream: { request: { init: { headers: {
    Authorization: "private-token", COOKIE: "session", "Proxy-Authorization": "proxy", Accept: "application/vnd.kvickchart.columns",
  } } } } };
  const copy = redactReplayCredentials(source);
  assert.deepEqual(copy.stream.request.init.headers, { Accept: "application/vnd.kvickchart.columns" });
  assert.equal(source.stream.request.init.headers.Authorization, "private-token");
});

test("live rendering includes presented native previews and excludes cancelled or coalesced work", () => {
  const requests = [
    { type: "axisDomainProposal", end: 100, previewPresented: true },
    { type: "axisDomainProposal", end: 120, previewPresented: false },
    { type: "axisDomainProposal", end: 140 },
    { type: "axisDomainProposal", end: 160, previewPresented: true, error: "failed" },
    { type: "render", end: 180, stats: { renderer: { presented: false } } },
    { type: "render", end: 200, stats: { renderer: { presented: true } } },
    { type: "axisDomainProposal", end: 300, previewPresented: true },
  ];
  const wheel = [{ type: "wheel", buttons: 0 }];
  assert.equal(countLiveRenders(requests, wheel, false, 250, 400), 2);
  assert.equal(countLiveRenders(requests, wheel, true, 250, 400), 2);
  const held = [{ type: "down", buttons: 1 }];
  assert.equal(countLiveRenders(requests, held, false, 250, 400), 3);
  assert.equal(countLiveRenders(requests, held, true, 250, 400), 2);
});
