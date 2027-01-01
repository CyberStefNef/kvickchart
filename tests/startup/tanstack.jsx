import { defineChart, lineY } from "@tanstack/charts";
import { Chart } from "@tanstack/charts/react";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";

export function Example({ rows }) {
  const definition = defineChart({
    marks: [lineY(rows, { x: "x", y: "y" })],
    scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear, grid: true } },
    svgAnimation: false,
    tooltip,
  });
  return <Chart width={800} height={400} definition={definition} ariaLabel="Values" />;
}
export const ready = (host) => host.querySelector('svg polyline[points], svg path[d*="L"][stroke]');
