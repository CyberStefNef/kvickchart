import { useLayoutEffect, useRef } from "react";
import { Chart, LineController, LineElement, PointElement, LinearScale, Tooltip } from "chart.js";

Chart.register(LineController, LineElement, PointElement, LinearScale, Tooltip);
export function Example({ rows }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    const chart = new Chart(canvas.current, {
      type: "line",
      data: { datasets: [{ data: rows, pointRadius: 0, borderColor: "blue" }] },
      options: { animation: false, responsive: false, parsing: false, scales: { x: { type: "linear" } } },
      plugins: [{ id: "ready", afterDraw: () => { canvas.current.dataset.drawn = ""; } }],
    });
    return () => chart.destroy();
  }, [rows]);
  return <canvas width={800} height={400} ref={canvas} />;
}
export const ready = (host) => host.querySelector("[data-drawn]");
