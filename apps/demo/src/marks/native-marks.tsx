import {
  Chart, useKvickChart,
  KvickChartCategoryLegend, KvickChartColorLegend, KvickChartLegend, KvickChartRadarLabels, KvickChartStatus, KvickChartTooltip,
} from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { useMemo } from "react";
import { comparisonDomains } from "./domains";
import { nativeExample } from "./samples";

const nativeExampleCaptions: Record<string, [string, string, string]> = {
  radar: ["Service profile", "Actual and forecast across four dimensions", "Shared scale · 0–40"],
  radial: ["Traffic by channel", "Visits on a shared circular scale", "Each full track represents 40 visits"],
  grouped: ["Revenue overview", "Actual and forecast by month", "January–April 2026"],
  stacked: ["Revenue breakdown", "Monthly totals by series", "January–April 2026"],
  percent: ["Revenue mix", "Each month as a share of the total", "January–April 2026"],
  horizontal: ["Monthly revenue", "Actual and forecast side by side", "January–April 2026"],
  pie: ["Traffic sources", "January–April 2026", "Visits by acquisition channel"],
  donut: ["Traffic sources", "January–April 2026", "Visits by acquisition channel"],
  interval: ["Activity timeline", "Independent and overlapping occurrences", "Original start and end positions"],
  heatmap: ["Activity by day", "Morning and afternoon sessions", "Monday–Tuesday · Two sessions daily"],
  candlestick: ["Daily price range", "Open, close, and intraday range", "Four sessions · Price in USD"],
  ohlc: ["Daily price range", "Open, high, low, and close", "Four sessions · Price in USD"],
  boxplot: ["Monthly distribution", "Median, quartiles, and full range", "January–April 2026"],
  errorbar: ["Monthly estimates", "Central estimate and uncertainty range", "January–April 2026"],
};

/** One category, polar, or multi-field mark, inside the card layout the browser tests measure. */
export function NativeMark({ kind, fixedDomains, cornerRadius, barGap, theme }: {
  kind: string; fixedDomains: boolean; cornerRadius: number; barGap: number; theme: "light" | "dark";
}) {
  const { definition, data } = useMemo(() => {
    const sample = nativeExample(kind, theme);
    return { ...sample, definition: { ...sample.definition, series: sample.definition.series.map(series => series.type === "bar" ? { ...series, cornerRadius, barGap } : series) } };
  }, [kind, theme, cornerRadius, barGap]);
  const initialState = useMemo(() => {
    if (kind === "radar" || kind === "radial") return { axisDomains: { y: { source: "fixed" as const, domain: [0, 40] as const } } };
    if (!fixedDomains || kind === "pie" || kind === "donut") return undefined;
    const { x, y } = comparisonDomains(kind);
    return { axisDomains: { x: { source: "fixed" as const, domain: x }, y: { source: "fixed" as const, domain: y } } };
  }, [fixedDomains, kind]);
  const chart = useKvickChart({ definition, data, initialState });
  const first = definition.series[0];
  const pie = ["pie", "donut", "radar", "radial"].includes(kind);
  const [title, description, footer] = nativeExampleCaptions[kind] ?? nativeExampleCaptions.grouped;
  const total = (data.value as number[]).reduce((sum, value) => sum + value, 0);
  return (
    <Chart.Root
      chart={chart}
      data-slot="kvick-chart"
      className="relative h-[360px] min-w-0 overflow-hidden [--kvick-ground:var(--card)] sm:h-[420px] rounded-xl border bg-card text-card-foreground shadow-sm"
      data-render-status={chart.status.renderStatus}
      data-kind={kind}
    >
      <header className={`pointer-events-none absolute inset-x-6 top-6 z-10 ${pie ? "text-center" : ""}`}>
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </header>
      <Chart.Surface
        className="absolute inset-0 size-full rounded-[inherit]"
        pixelRatio={kind === "radar" ? "device" : 1}
        aria-label={`${kind} chart`}
        hoverMode="auto"
        dragPan={!pie}
        wheelZoom={pie ? false : "focused"}
      />
      <Chart.Pane
        id={chart.ids.panes.main}
        style={{
          height: "100%",
          padding: pie
            ? "92px 24px 116px"
            : kind === "heatmap"
              ? "92px 24px 148px 96px"
              : "92px 24px 96px 64px",
          boxSizing: "border-box",
          pointerEvents: "none",
        }}
      >
        <Chart.Plot data-example-plot style={{ position: "relative", width: "100%", height: "100%" }}>
          {kind === "donut" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-semibold tracking-tight tabular-nums">{total}</span>
              <span className="mt-1 text-xs text-muted-foreground">Visits</span>
            </div>
          )}
        </Chart.Plot>
      </Chart.Pane>
      {!pie && (
        <>
          <Chart.AxisTicks
            className="text-[11px] text-muted-foreground"
            axisId={chart.ids.axes.x}
            paneId={chart.ids.panes.main}
          />
          <Chart.AxisTicks
            className="text-[11px] text-muted-foreground"
            axisId={chart.ids.axes.y}
            paneId={chart.ids.panes.main}
            tickLaneSize={kind === "heatmap" ? 88 : 56}
          />
        </>
      )}
      {first.type === "radar" && <KvickChartRadarLabels seriesId={first.id} />}
      {(first.type === "bar" || first.type === "radar") && (
        <KvickChartLegend className="absolute bottom-12 left-16 right-6 justify-center text-muted-foreground" />
      )}
      {(first.type === "pie" || first.type === "radial") && (
        <KvickChartCategoryLegend
          categories={definition.axes[0].categories ?? []}
          colors={first.colors ?? []}
          className="absolute bottom-12 inset-x-4 justify-center text-muted-foreground"
        />
      )}
      {first.type === "heatmap" && (
        <KvickChartColorLegend
          domain={first.colorScale!.domain!}
          colors={first.colorScale!.colors!}
          label="Intensity"
          className="absolute bottom-12 left-24 right-6"
        />
      )}
      <p className="pointer-events-none absolute inset-x-4 bottom-5 text-center text-xs text-muted-foreground">{footer}</p>
      <Chart.Cursor aria-hidden="true" data-slot="kvick-chart-cursor" className="z-30 text-muted-foreground" />
      <KvickChartTooltip />
      <KvickChartStatus />
    </Chart.Root>
  );
}
