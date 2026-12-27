import type { ComponentProps, ReactNode } from "react";
import type { RendererBridgeError } from "@kvickchart/core";
import { Chart } from "../chart.tsx";
import { cx } from "./shared.ts";

/** Props for `KvickChartStatus`: what to show while there is no chart to see. */
export type KvickChartStatusProps = Omit<ComponentProps<"div">, "children"> & {
  readonly empty?: ReactNode;
  readonly error?: ReactNode | ((error: unknown) => ReactNode);
  readonly loading?: ReactNode;
  /** The note on a chart whose data does not fit into its memory. */
  readonly memoryFull?: ReactNode;
  readonly unsupported?: ReactNode;
};

/** The message over a chart that is loading, empty, unsupported, or broken. */
export function KvickChartStatus({
  className,
  empty = "No data to display",
  error = "Chart couldn’t be rendered",
  loading = "Preparing chart…",
  memoryFull,
  unsupported = "Interactive charts aren’t supported in this browser",
  ...props
}: KvickChartStatusProps) {
  return (
    <Chart.Status>
      {({ state, error: cause }) => {
        if (state === "ready") {
          const { code, message } = (cause ?? {}) as Partial<RendererBridgeError>;
          return code === "memory_full"
            ? <div className="kvick-notice" data-slot="kvick-chart-notice" role="status">{memoryFull ?? message}</div>
            : null;
        }
        const failure = typeof error === "function" ? error(cause) : error;
        return (
          <div
            aria-live={state === "error" ? "assertive" : "polite"}
            data-slot="kvick-chart-status"
            data-state={state}
            role={state === "error" ? "alert" : "status"}
            {...props}
            className={cx("kvick-status", className)}
          >
            {{ loading, empty, unsupported, error: failure }[state]}
          </div>
        );
      }}
    </Chart.Status>
  );
}
