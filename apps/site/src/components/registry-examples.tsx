import { documentationUrl, sitePath } from "../lib/shared";
import { ClientOnly } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { chartExamples } from "./registry-chart-catalog";
import quickstartSource from "../examples/registry-quickstart.tsx?raw";
import { LivePlayground } from "./live-playground";
import { Link } from "@tanstack/react-router";


export function RegistryInstall({ item = "kvick-chart-basic" }: { item?: string }) {
  const [origin, setOrigin] = useState(import.meta.env.KVICKCHART_DOCS_ORIGIN ?? "");
  const [copyMessage, setCopyMessage] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const path = sitePath(`/r/${item}.json`);
  const command = `npx shadcn@latest add ${origin ? `${origin}${path}` : `${documentationUrl}/r/${item}.json`}`;
  return <div className="docs-install">
    <p>Add this block to your existing shadcn application. Its chart components are copied into your project.</p>
    <pre><code>{command}</code></pre>
    <div className="docs-install-actions">
      <button type="button" disabled={!origin} onClick={async () => { try { await navigator.clipboard.writeText(command); setCopyMessage("Copied"); } catch { setCopyMessage("Select and copy the command above."); } }}>Copy install command</button>
      <a href={path} download>Download registry item</a>
      <span role="status">{copyMessage}</span>
    </div>
  </div>;
}

function useClientReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  return ready;
}

export function ChartCatalog() {
  const ready = useClientReady();
  const [query, setQuery] = useState("");
  const matches = [...chartExamples].sort((a, b) => Number(a.special) - Number(b.special)).filter(chart => `${chart.title} ${chart.kind}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="my-6">
    <input disabled={!ready} aria-label="Find a chart" type="search" placeholder="Find a chart…" className="docs-search-field" value={query} onChange={event => setQuery(event.target.value)} />
    <div className="chart-catalog-grid">{matches.map(chart => <Link key={chart.kind} to="/docs/$" params={{ _splat: `components/${chart.kind}` }} className="chart-catalog-item">
      <ChartSpecimen kind={chart.kind} />
      <span>{chart.special ? "Workflow" : "Chart block"}</span>
      <strong>{chart.title} <span aria-hidden="true">↗</span></strong>
      <span className="chart-catalog-meta">Edit · Explore · Install</span>
    </Link>)}</div>
    {!matches.length && <p role="status">No matching charts. Try “bar”, “signal”, or “pie”.</p>}
  </div>;
}

export function ChartExample({ kind, example }: { kind: string; example?: "quickstart" }) {
  const source = example === "quickstart" ? quickstartSource : chartExamples.find(chart => chart.kind === kind)?.source;
  if (!source) return <p>Unknown chart example.</p>;
  return <div className="chart-example docs-breakout" data-chart-example={kind}>
    <p className="example-caption"><span className="signal-dot" /> A working example. Make it yours.</p>
    <ClientOnly fallback={<div className="playground-placeholder">Loading the editor and chart…</div>}><LivePlayground key={`${kind}-${example ?? "default"}`} initialCode={source + (kind === "remote" ? '\n\nexport default function Preview({ theme }: { theme?: "light" | "dark" }) {\n  return <KvickChartRemote url="/examples/signal.columns" theme={theme} />;\n}\n'.replace('/examples/signal.columns', sitePath('/examples/signal.columns')) : "")} title={example === "quickstart" ? "MyChart.tsx" : `kvick-chart-${kind}.tsx`} /></ClientOnly>
  </div>;
}


export function ChartSpecimen({ kind }: { kind: string }) {
  const circular = ["pie", "donut", "radial"].includes(kind);
  const bars = ["bar", "grouped", "stacked", "percent", "horizontal"].includes(kind);
  const ranges = ["candlestick", "ohlc", "boxplot", "errorbar"].includes(kind);
  return <svg className="chart-specimen" viewBox="0 0 180 90" fill="none" aria-hidden="true">
    {!circular && <path d="M5 15H175M5 45H175M5 75H175" stroke="currentColor" opacity=".12" />}
    {circular ? kind === "pie" ? <><circle cx="90" cy="45" r="35" fill="currentColor" opacity=".18" /><path d="M90 45V10A35 35 0 1 1 59 61Z" fill="currentColor" /></> : kind === "radial" ? <>{[32, 23, 14].map((r, i) => <g key={r}><circle cx="90" cy="45" r={r} stroke="currentColor" strokeWidth="6" opacity=".12" /><circle cx="90" cy="45" r={r} stroke="currentColor" strokeWidth="6" strokeDasharray={`${r * (5 - i)} ${r * 7}`} transform="rotate(-90 90 45)" opacity={1 - i * .22} /></g>)}</> : <><circle cx="90" cy="45" r="32" stroke="currentColor" strokeWidth="12" opacity=".15" /><circle cx="90" cy="45" r="32" stroke="currentColor" strokeWidth="12" strokeDasharray="126 202" transform="rotate(-90 90 45)" /></> :
    kind === "heatmap" ? Array.from({ length: 24 }, (_, i) => <rect key={i} x={9 + (i % 6) * 28} y={5 + Math.floor(i / 6) * 21} width="24" height="17" fill="currentColor" opacity={.15 + ((i * 7) % 11) / 13} />) :
    kind === "radar" ? <><path d="M90 4 132 35 116 82H64L48 35Z M90 20 116 39 106 66H74L64 39Z" stroke="currentColor" opacity=".25" /><path d="M90 10 117 39 113 77 76 63 52 35Z" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="2" /></> :
    ranges ? [32, 67, 102, 137].map((x, i) => <g key={x}><path d={`M${x} ${8 + i * 6}V${75 - i * 4}`} stroke="currentColor" />{kind === "ohlc" ? <path d={`M${x - 9} ${28 + i * 4}H${x}M${x} ${48 - i * 3}H${x + 9}`} stroke="currentColor" strokeWidth="3" /> : kind === "errorbar" ? <><path d={`M${x - 8} ${8 + i * 6}H${x + 8}M${x - 8} ${75 - i * 4}H${x + 8}`} stroke="currentColor" /><circle cx={x} cy={40 + i * 2} r="4" fill="currentColor" /></> : <><rect x={x - 8} y={25 + i * 4} width="16" height={28 - i * 3} fill="currentColor" fillOpacity={i % 2 ? .25 : .7} stroke="currentColor" />{kind === "boxplot" && <path d={`M${x - 8} ${38 + i * 3}H${x + 8}M${x - 6} ${8 + i * 6}H${x + 6}M${x - 6} ${75 - i * 4}H${x + 6}`} stroke="currentColor" />}</>}</g>) :
    bars ? [30, 58, 42, 70, 51].map((height, i) => kind === "horizontal" ? <rect key={i} x="8" y={6 + i * 16} width={height * 2} height="10" fill="currentColor" opacity={.4 + i * .12} /> : <g key={i}><rect x={12 + i * 33} y={82 - height} width={kind === "grouped" ? 11 : 20} height={height} fill="currentColor" opacity={.4 + i * .12} />{kind === "grouped" && <rect x={25 + i * 33} y={96 - height} width="11" height={height - 14} fill="currentColor" opacity=".25" />}{["stacked", "percent"].includes(kind) && <rect x={12 + i * 33} y={kind === "percent" ? 7 : 64 - height} width="20" height={kind === "percent" ? 73 - height : 16} fill="currentColor" opacity=".2" />}</g>) :
    kind === "scatter" ? Array.from({ length: 22 }, (_, i) => <circle key={i} cx={10 + i * 7.4} cy={73 - i * 2.4 + Math.sin(i * 2) * 13} r="3" fill="currentColor" opacity=".65" />) : <><path d="M5 66C22 66 25 25 45 25S70 74 90 60 111 12 131 20 152 49 175 8" stroke="currentColor" strokeWidth="2.5" />{kind === "area" && <path d="M5 66C22 66 25 25 45 25S70 74 90 60 111 12 131 20 152 49 175 8V85H5Z" fill="currentColor" opacity=".15" />}{["signals", "basic"].includes(kind) && <path d="M5 32C22 32 25 62 45 62S70 14 90 28 111 77 131 69 152 40 175 81" stroke="currentColor" opacity=".4" />}</>}
  </svg>;
}
