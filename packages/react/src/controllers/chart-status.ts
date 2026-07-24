import type { KvickChartRuntimeStatus } from "@kvickchart/core";

export type KvickChartViewState =
  | "loading"
  | "ready"
  | "empty"
  | "unsupported"
  | "error";

export type KvickChartViewStatus = {
  readonly state: KvickChartViewState;
  readonly runtime: KvickChartRuntimeStatus;
  readonly error?: unknown;
};

export function resolveChartViewStatus(options: {
  readonly runtime: KvickChartRuntimeStatus;
  readonly rowCount?: number;
  readonly seriesCount?: number;
}): KvickChartViewStatus {
  const { runtime } = options;

  if (
    runtime.coreStatus === "failed" ||
    runtime.surfaceStatus === "failed" ||
    runtime.renderStatus === "failed"
  ) {
    return {
      state: "error",
      runtime,
      error: runtime.error,
    };
  }

  if (runtime.surfaceStatus === "unsupported") {
    return {
      state: "unsupported",
      runtime,
      error: runtime.error,
    };
  }

  if (options.seriesCount === 0 || options.rowCount === 0) {
    return {
      state: "empty",
      runtime,
    };
  }

  if (
    options.rowCount === undefined ||
    options.seriesCount === undefined ||
    runtime.surfaceStatus !== "ready" ||
    runtime.renderStatus !== "rendered"
  ) {
    return {
      state: "loading",
      runtime,
    };
  }

  return {
    state: "ready",
    runtime,
  };
}
