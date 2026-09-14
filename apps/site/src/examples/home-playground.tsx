import { useMemo } from "react";
import { colorFromHex, defineChart, useKvickChart } from "@kvickchart/react";
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart";

const data = Array.from({ length: 80 }, (_, x) => ({
  time: x,
  signal: 35 + Math.sin(x / 8) * 14 + Math.cos(x / 3) * 3,
  baseline: 30 + Math.cos(x / 12) * 9,
}));

export default function SignalChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  const definition = useMemo(() => defineChart<(typeof data)[number]>()({
    axes: [
      { id: "x", dimension: "x", label: "Time", unit: "s" },
      { id: "y", dimension: "y", label: "Amplitude" },
    ],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [
      { id: "signal", label: "Signal", type: "line", x: "time", y: "signal", pane: "main", xAxis: "x", yAxis: "y", color: colorFromHex("#0d9488"), stroke: { width: 2.5 } },
      { id: "baseline", label: "Reference", type: "line", x: "time", y: "baseline", pane: "main", xAxis: "x", yAxis: "y", color: colorFromHex("#dd8752"), stroke: { width: 1.5 } },
    ],
    theme: kvickChartThemes[theme],
  }), [theme]);
  const chart = useKvickChart({ data, definition });
  return <KvickChartFrame chart={chart} aria-label="Signal and reference" surfaceProps={{ hoverMode: "x" }} />;
}
