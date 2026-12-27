import type { KvickChartRuntimeStatus } from "@kvickchart/core";

declare const process: { readonly env: { readonly NODE_ENV?: string } };

/** Bundlers replace exactly the text `process.env.NODE_ENV`. A page without a bundler has no `process`. */
export function shouldRunDevelopmentDiagnostics(): boolean {
  try {
    return process.env.NODE_ENV !== "production";
  } catch {
    return false;
  }
}

export function clearStatusError(
  status: KvickChartRuntimeStatus,
  recoveredArea: "core" | "surface" | "render",
): unknown {
  if (recoveredArea !== "core" && status.coreStatus === "failed") {
    return status.error;
  }
  if (recoveredArea !== "surface" && status.surfaceStatus === "failed") {
    return status.error;
  }
  if (recoveredArea !== "render" && status.renderStatus === "failed") {
    return status.error;
  }
  return undefined;
}
