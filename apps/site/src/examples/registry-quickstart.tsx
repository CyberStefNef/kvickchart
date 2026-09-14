import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export function MyChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  return <KvickChartLine data={readings} theme={theme} />;
}
