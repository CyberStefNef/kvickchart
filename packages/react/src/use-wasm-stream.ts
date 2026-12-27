import { useCallback, useEffect, useRef, useState } from "react";
import { loadWasmStream, type WasmStreamDataset } from "@kvickchart/wasm-renderer";

/** Where a stream comes from: an address, or an address with a method, headers, or body. */
export type WasmStreamRequest = string | Omit<Parameters<typeof loadWasmStream>[0], "progressive">;

/** Options of `useWasmStream`. */
export type WasmStreamOptions = {
  /**
   * Called before each request, for a token that changes. New headers do not load the data again;
   * put anything that should into the request.
   */
  readonly headers?: () => Record<string, string> | Promise<Record<string, string>>;
};

/** The state of a stream in `useWasmStream`. */
export type UseWasmStreamResult<Row = Record<string, number>> = {
  /** What has arrived so far, for the chart's `data`; `undefined` before the first values. */
  readonly data: Readonly<Record<Extract<keyof Row, string>, WasmStreamDataset["data"][string]>> | undefined;
  /** The same columns with their `metadata` and `pointCount`. */
  readonly source: WasmStreamDataset | undefined;
  /** True until the last value is there. */
  readonly loading: boolean;
  readonly error: Error | undefined;
  /** Loads again from the start. */
  readonly retry: () => void;
};

type StreamState = Pick<UseWasmStreamResult, "source" | "loading" | "error">;
const idle: StreamState = { source: undefined, loading: false, error: undefined };

/**
 * Streams columns from a server straight into the renderer. They never become JavaScript arrays,
 * and the chart draws them while they arrive. The server answers with `columnsResponse` from
 * `@kvickchart/react/server`, or with `encode_columns` in Python.
 *
 * It cancels the request and frees the memory when the component unmounts or the request changes.
 * After a change, the old source stays until the first values of the new one are there.
 * Pass `null` to load nothing. Give the result to `<KvickChart stream={…} />`.
 */
export function useWasmStream<Row = Record<string, number>>(
  request: WasmStreamRequest | null,
  options: WasmStreamOptions = {},
): UseWasmStreamResult<Row> {
  // The content decides, so a request written inline does not load again on every render.
  const key = request && JSON.stringify(typeof request === "string" ? { url: request } : request);
  const getHeaders = useRef(options.headers);
  getHeaders.current = options.headers;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<StreamState>({ ...idle, loading: key !== null });

  useEffect(() => {
    if (key === null) {
      setState(idle);
      return;
    }
    const controller = new AbortController();
    let latest: WasmStreamDataset | undefined;
    let finished = false;
    let frame = 0;
    const show = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      setState({ source: latest, loading: !finished, error: undefined });
    };
    /** An aborted or failed load has no values left, so nothing may draw them. */
    const drop = (next: Partial<StreamState>) => setState((current) => ({
      ...current, ...next, source: current.source?.id === latest?.id ? undefined : current.source,
    }));
    setState((current) => ({ ...current, loading: true, error: undefined }));
    const load = async () => {
      const { url, init } = JSON.parse(key) as Exclude<WasmStreamRequest, string>;
      const headers = await getHeaders.current?.();
      controller.signal.throwIfAborted();
      return loadWasmStream({ url, init: { ...init, headers: { ...init?.headers, ...headers } } }, {
        signal: controller.signal,
        onUpdate(next) {
          // The first update only has the header. Later ones can come faster than the screen draws.
          if (controller.signal.aborted || !next.columns[0]?.length) return;
          latest = next;
          frame ||= requestAnimationFrame(show);
        },
      });
    };
    load().then((next) => {
      if (controller.signal.aborted) return next.dispose();
      latest = next;
      finished = true;
      show();
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      cancelAnimationFrame(frame);
      drop({ loading: false, error: cause instanceof Error ? cause : new Error(String(cause)) });
    });
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      if (!finished && latest) drop({});
    };
  }, [key, attempt]);

  const { source } = state;
  // Runs after the chart has moved to the next source, and when the component unmounts.
  useEffect(() => source && (() => source.dispose()), [source?.id]);
  useEffect(() => () => setState({ ...idle, loading: true }), []);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);
  return { ...state, data: source?.data as UseWasmStreamResult<Row>["data"], retry };
}
