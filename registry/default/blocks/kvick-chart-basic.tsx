"use client"

import * as React from "react"
import { Chart, defineChart, useKvickChart } from "@kvickchart/react"

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartDataTable,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartToolbar,
  KvickChartTooltip,
} from "@/components/ui/kvick-chart"

type Point = {
  time: number
  value: number
}

const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "value",
      type: "line",
      x: "time",
      y: "value",
      xAxis: "time",
      yAxis: "value",
      pane: "main",
      label: "Value",
      color: [0.15, 0.64, 0.75, 1],
    },
  ],
})

const data: readonly Point[] = Array.from({ length: 120 }, (_, index) => ({
  time: Date.UTC(2026, 0, 1, 0, index),
  value: 48 + Math.sin(index / 10) * 12 + Math.cos(index / 4) * 3,
}))

export function KvickChartBasic() {
  const chart = useKvickChart({ data, definition })
  const [dataVisible, setDataVisible] = React.useState(false)

  return (
    <div className="grid gap-3">
      <div>
        <h2 className="font-medium">Value over time</h2>
        <p className="text-sm text-muted-foreground">
          An interactive line chart with 120 one-minute samples.
        </p>
      </div>
      <KvickChartContainer chart={chart} className="h-80">
        <KvickChartSurface
          aria-label="Value over time"
          hoverMode="x"
          onViewDataRequest={() => setDataVisible(true)}
        />
        <KvickChartInteractionOverlay />
        <KvickChartCursor />
        <KvickChartStatus />
        <KvickChartToolbar
          dataVisible={dataVisible}
          onDataVisibleChange={setDataVisible}
        />
        <Chart.Pane
          id={chart.ids.panes.main}
          className="pointer-events-none relative z-[1] h-full p-8 pb-12 pl-14"
        >
          <Chart.Plot className="relative size-full border-l border-b">
            <Chart.SelectionOverlay
              axisId={chart.ids.axes.time}
              renderInterval={(context) => (
                <div
                  className="border-x border-primary/50 bg-primary/15"
                  key={context.interval.id}
                  style={context.style}
                />
              )}
            />
          </Chart.Plot>
        </Chart.Pane>
        <Chart.AxisTicks
          axisId={chart.ids.axes.time}
          paneId={chart.ids.panes.main}
          className="z-[2] text-[11px] text-muted-foreground"
        />
        <Chart.AxisTicks
          axisId={chart.ids.axes.value}
          paneId={chart.ids.panes.main}
          className="z-[2] text-[11px] text-muted-foreground"
        />
        <KvickChartTooltip />
        <KvickChartLegend className="absolute inset-x-0 bottom-3 z-[2] justify-center" />
        <KvickChartDataTable
          onClose={() => setDataVisible(false)}
          open={dataVisible}
        />
      </KvickChartContainer>
    </div>
  )
}
