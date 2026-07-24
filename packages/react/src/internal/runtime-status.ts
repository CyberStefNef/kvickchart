import type { KvickChartRuntimeStatus } from "@kvickchart/core";

export function shouldRunDevelopmentDiagnostics(): boolean {
  const maybeProcess = (globalThis as {
    readonly process?: { readonly env?: { readonly NODE_ENV?: string } };
  }).process;
  return maybeProcess?.env?.NODE_ENV !== "production";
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
