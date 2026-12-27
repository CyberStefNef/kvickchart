import { describe, expect, test } from "vite-plus/test";

import { resolveChartViewStatus } from "../src/controllers/chart-status";

const readyRuntime = {
  coreStatus: "ready",
  surfaceStatus: "ready",
  renderStatus: "rendered",
} as const;

describe("chart view status", () => {
  test("distinguishes loading, ready, and empty charts", () => {
    expect(
      resolveChartViewStatus({
        runtime: { ...readyRuntime, surfaceStatus: "unmounted", renderStatus: "idle" },
        rowCount: 20,
        seriesCount: 1,
      }).state,
    ).toBe("loading");
    expect(
      resolveChartViewStatus({
        runtime: readyRuntime,
        rowCount: 20,
        seriesCount: 1,
      }).state,
    ).toBe("ready");
    expect(
      resolveChartViewStatus({
        runtime: { ...readyRuntime, renderStatus: "idle" },
        rowCount: 0,
        seriesCount: 1,
      }).state,
    ).toBe("empty");
    expect(
      resolveChartViewStatus({
        runtime: readyRuntime,
        rowCount: 20,
        seriesCount: 0,
      }).state,
    ).toBe("empty");
  });

  test("a chart whose renderer is replaced keeps its picture and shows no loading message", () => {
    const runtime = { ...readyRuntime, surfaceStatus: "unmounted", renderStatus: "idle", replacing: true } as const;
    expect(resolveChartViewStatus({ runtime, rowCount: 20, seriesCount: 1 }).state).toBe("ready");
    expect(resolveChartViewStatus({ runtime: { ...runtime, surfaceStatus: "failed" }, rowCount: 20, seriesCount: 1 }).state)
      .toBe("error");
  });

  test("prioritizes renderer failures and unsupported surfaces over empty data", () => {
    const failure = new Error("GPU initialization failed");
    expect(
      resolveChartViewStatus({
        runtime: {
          ...readyRuntime,
          surfaceStatus: "failed",
          renderStatus: "idle",
          error: failure,
        },
        rowCount: 0,
        seriesCount: 1,
      }),
    ).toMatchObject({ state: "error", error: failure });
    expect(
      resolveChartViewStatus({
        runtime: {
          ...readyRuntime,
          surfaceStatus: "unsupported",
          renderStatus: "idle",
        },
        rowCount: 0,
        seriesCount: 1,
      }).state,
    ).toBe("unsupported");
  });
});
