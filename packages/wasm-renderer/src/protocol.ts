import type { RendererSurface } from "@kvickchart/core";

/** What the page asks of the renderer worker. The worker does not answer requests with ID 0. */
export type RendererWorkerRequest = {
  readonly id: number;
  readonly type:
    | "loadStream"
    | "initialize"
    | "setRenderInput"
    | "setAxisDomains"
    | "setAxisNavigation"
    | "setSeriesEmphasis"
    | "setSeriesStyles"
    | "resize"
    | "render"
    | "finishReveal"
    | "axisTicks"
    | "resolvedAxisDomains"
    | "axisDomainProposal"
    | "pick"
    | "navigatePick"
    | "destroy";
  readonly payload?: unknown;
};

/** The canvas stays in the worker, so a new size comes without it. */
export type RendererSurfaceConfigPayload = Omit<RendererSurface, "canvas">;
