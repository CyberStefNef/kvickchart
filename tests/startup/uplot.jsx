import { useLayoutEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

export function Example({ rows }) {
  const host = useRef(null);
  useLayoutEffect(() => {
    const plot = new uPlot({
      width: 800, height: 400, scales: { x: { time: false } },
      series: [{}, { label: "Values", stroke: "blue", points: { show: false } }],
      hooks: { draw: [() => { host.current.dataset.drawn = ""; }] },
    }, [rows.map(row => row.x), rows.map(row => row.y)], host.current);
    return () => plot.destroy();
  }, [rows]);
  return <div ref={host} />;
}
export const ready = (host) => host.querySelector("[data-drawn]");
