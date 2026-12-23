import { useLayoutEffect, useMemo, type RefObject } from "react";
import type { KvickRendererBridge, RendererRevealOptions } from "@kvickchart/core";

/** Native GPU reveal. Works with ordinary data and worker-owned streams. */
export type ChartRevealOptions = RendererRevealOptions;

/** Forward presentation settings to the renderer. This binding creates no visual elements. */
export function createChartRevealRenderer(
  renderer: KvickRendererBridge,
  getRoot: () => HTMLElement | null,
  options: ChartRevealOptions = {},
) {
  let interrupted = false;
  const motion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  const interrupt = () => {
    interrupted = true;
    void renderer.finishReveal?.();
  };
  const changed = () => {
    if (motion?.matches || globalThis.document?.hidden) interrupt();
  };
  let root: HTMLElement | null = null;
  let listening = false;
  // Listen from the first input on: a binding created by a discarded render
  // never receives one and must not leave listeners behind.
  const attach = () => {
    if (!listening) {
      listening = true;
      motion?.addEventListener("change", changed);
      globalThis.document?.addEventListener("visibilitychange", changed);
    }
    const next = getRoot();
    if (root === next) return;
    root?.removeEventListener("pointerdown", interrupt);
    root?.removeEventListener("wheel", interrupt);
    root = next;
    root?.addEventListener("pointerdown", interrupt, { passive: true });
    root?.addEventListener("wheel", interrupt, { passive: true });
  };
  return {
    renderer: {
      ...renderer,
      setRenderInput(input) {
        attach();
        return renderer.setRenderInput({
          ...input,
          reveal: {
            ...options,
            complete:
              options.complete ||
              interrupted ||
              motion?.matches ||
              globalThis.document?.hidden ||
              false,
          },
        });
      },
    } satisfies KvickRendererBridge,
    dispose() {
      root?.removeEventListener("pointerdown", interrupt);
      root?.removeEventListener("wheel", interrupt);
      motion?.removeEventListener("change", changed);
      globalThis.document?.removeEventListener("visibilitychange", changed);
      listening = false;
      root = null;
      void renderer.finishReveal?.();
    },
  };
}

/** Bind a renderer reveal to the chart root and dispose it when the binding changes. */
export function useChartRevealRenderer(
  renderer: KvickRendererBridge | null | undefined,
  root: RefObject<HTMLElement | null>,
  options: ChartRevealOptions | undefined,
): KvickRendererBridge | null | undefined {
  const binding = useMemo(
    () =>
      renderer && options
        ? createChartRevealRenderer(renderer, () => root.current, options)
        : undefined,
    [
      renderer,
      root,
      options?.mode,
      options?.axisId,
      options?.duration,
      options?.complete,
      options?.easing,
      Boolean(options),
    ],
  );
  useLayoutEffect(() => () => binding?.dispose(), [binding]);
  return binding?.renderer ?? renderer;
}
