import type { KvickChartRuntimeStatus } from "@kvickchart/core";

/** View-level lifecycle states used to select loading, empty, fallback, or chart UI. */
export type KvickChartViewState =
  | "loading"
  | "ready"
  | "empty"
  | "unsupported"
  | "error";

/** View state paired with the lower-level runtime status and original failure cause. */
export type KvickChartViewStatus = {
  readonly state: KvickChartViewState;
  readonly runtime: KvickChartRuntimeStatus;
  readonly error?: unknown;
};

/** Resolves runtime state and data cardinality into one view-level status. */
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
    (!runtime.replacing && (runtime.surfaceStatus !== "ready" || runtime.renderStatus !== "rendered"))
  ) {
    return {
      state: "loading",
      runtime,
    };
  }

  return {
    state: "ready",
    runtime,
    error: runtime.error,
  };
}
