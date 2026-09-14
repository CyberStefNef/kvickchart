import { createChartContext, defineChart, useKvickChart } from "../src";

const definition = defineChart<{ time: Date; value: number }>()({
  axes: [
    { id: "time", dimension: "x" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "signal",
      type: "line",
      pane: "main",
      x: "time",
      y: "value",
      xAxis: "time",
      yAxis: "value",
    },
  ],
});
function useMetricsChart() {
  return useKvickChart({ definition, data: [{ time: new Date(0), value: 1 }] });
}
const MetricsChart = createChartContext<ReturnType<typeof useMetricsChart>>();
function ExtractedControl() {
  const chart = MetricsChart.useChart();
  const series: "signal" = chart.ids.series.signal;
  // @ts-expect-error the context preserves exact series IDs
  chart.ids.series.missing;
  // @ts-expect-error the context preserves exact command targets
  chart.setSeriesVisible("missing", false);
  void chart.setSeriesVisible(series, false);
}
void ExtractedControl;

// The data hook exposes application capabilities; renderer input is separate.
import { useChartData, useChartRendererInput, type ChartDataView } from "../src";
import type { RendererInput } from "@kvickchart/core";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const dataContract: Equal<ReturnType<typeof useChartData>, ChartDataView | undefined> = true;
const rendererContract: Equal<ReturnType<typeof useChartRendererInput>, RendererInput | undefined> = true;
void dataContract;
void rendererContract;
