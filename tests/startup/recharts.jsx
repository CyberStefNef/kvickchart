import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";

export function Example({ rows }) {
  return <LineChart width={800} height={400} data={rows}>
    <CartesianGrid />
    <XAxis type="number" dataKey="x" />
    <YAxis />
    <Line dataKey="y" dot={false} isAnimationActive={false} />
    <Tooltip />
  </LineChart>;
}
export const ready = (host) => host.querySelector("path.recharts-line-curve[d]");
