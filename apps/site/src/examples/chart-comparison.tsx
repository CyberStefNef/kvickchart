import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, RadialBar, RadialBarChart, Area, AreaChart, Bar, BarChart, CartesianGrid, ErrorBar, Label, Line, LineChart, Pie, PieChart, Rectangle, Scatter, ScatterChart, XAxis, YAxis, usePlotArea } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "../components/ui/chart";
import { useTheme } from "../components/theme-provider";
import { nativeExample } from "../live/code";
import { NativeMarks, nativeExampleCaptions } from "./native-marks";
import { MarkGallery, createMarkGalleryData, type MarkGallerySeries } from "./mark-gallery";
import { comparisonDomains } from "./comparison-domains";
import { exampleCssColors, exampleMarkStyles, examplePalette } from "./chart-theme";

export const comparisonTypes = [
  ["line", "Line"], ["area", "Area"], ["bar", "Numeric bars"], ["scatter", "Scatter"],
  ["grouped", "Grouped bars"], ["stacked", "Stacked bars"], ["percent", "100% bars"],
  ["radar", "Radar"], ["radial", "Radial"],
  ["horizontal", "Horizontal bars"], ["pie", "Pie"], ["donut", "Donut"],
  ["heatmap", "Heatmap"], ["candlestick", "Candlestick"], ["ohlc", "OHLC"],
  ["boxplot", "Box plot"], ["errorbar", "Error bars"],
] as const;
const basic = new Set(["line", "area", "bar", "scatter"]);
const custom = new Set(["scatter", "heatmap", "candlestick", "ohlc", "boxplot", "errorbar"]);
const colors = exampleCssColors.palette;
function heatColor(value: number) {
  const t = Math.max(0, Math.min(1, value / 100));
  const rgb = [0, 1, 2].map((i) => {
    const linear = examplePalette[2][i] * (1 - t) + examplePalette[3][i] * t;
    return Math.round(255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055));
  });
  return `rgb(${rgb.join(" ")})`;
}
const titles: Record<string, string> = { line: "Revenue trend", area: "Revenue over time", bar: "Revenue by period", scatter: "Observation spread" };
const axis = { tickLine: false, axisLine: false, tickMargin: 10, fontSize: 11 };

/** Only keep nearby native canvases mounted, so a long review does not exhaust GPU contexts. */
function ComparisonPair({ kind, label }: { kind: string; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const [cornerRadius, setCornerRadius] = useState(4);
  const [gradient, setGradient] = useState(false);
  const [barGap, setBarGap] = useState(4);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      // Rapid scrolling can deliver an exit and re-entry together. This observer
      // owns one section, so the last record is its current visibility.
      const entry = entries.at(-1);
      if (entry) setVisible(entry.isIntersecting);
    }, { rootMargin: "250px" });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const link = basic.has(kind) ? (kind === "scatter" ? "https://recharts.github.io/en-US/examples/SimpleScatterChart/" : `https://ui.shadcn.com/charts/${kind === "bar" ? "bar" : kind}`) : `https://ui.shadcn.com/charts/${kind === "pie" || kind === "donut" ? "pie" : kind === "radar" || kind === "radial" ? kind : "bar"}`;
  return <section ref={ref} id={kind} data-comparison={kind} className="scroll-mt-24 border-t py-8">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-xl font-semibold tracking-tight">{label}</h2>
      <a className="text-sm text-muted-foreground underline underline-offset-4" href={custom.has(kind) ? "https://recharts.github.io/en-US/api/" : link} target="_blank" rel="noreferrer">{custom.has(kind) ? "Custom Recharts reference · no stock shadcn example" : "shadcn example reference"}</a>
    </div>
    {["bar", "grouped", "stacked", "percent", "horizontal"].includes(kind) && <label className="mb-4 flex items-center gap-3 text-sm text-muted-foreground">Bar radius<input aria-label="Bar radius" type="range" min={0} max={12} step={1} value={cornerRadius} onChange={(event) => setCornerRadius(Number(event.target.value))} /><output>{cornerRadius}px</output></label>}
    {["grouped", "horizontal"].includes(kind) && <label className="mb-4 flex items-center gap-3 text-sm text-muted-foreground">Bar gap<input aria-label="Bar gap" type="range" min={0} max={16} step={1} value={barGap} onChange={(event) => setBarGap(Number(event.target.value))} /><output>{barGap}px</output></label>}
    {kind === "area" && <label className="mb-4 flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={gradient} onChange={(event) => setGradient(event.target.checked)} />Gradient fill</label>}
    <div className="grid gap-4 lg:grid-cols-2">
      <div data-comparison-native><p className="px-6 text-sm font-medium">KvickChart · Native GPU</p><div className="min-h-[392px] sm:min-h-[468px]">{visible && (basic.has(kind) ? <MarkGallery compact comparison cornerRadius={cornerRadius} gradient={gradient} series={kind as MarkGallerySeries} /> : <NativeMarks kind={kind} comparison cornerRadius={cornerRadius} barGap={barGap} />)}</div></div>
      <div data-comparison-reference><p className="px-6 text-sm font-medium">shadcn/ui · Recharts{custom.has(kind) ? " · Custom mark" : ""}</p><div className="min-h-[392px] sm:min-h-[468px]">{visible && <ReferenceChart kind={kind} gradient={gradient} cornerRadius={cornerRadius} barGap={barGap} />}</div></div>
    </div>
  </section>;
}

export function ChartComparison() {
  return <>
    <nav aria-label="Chart comparison types" className="mb-8 flex flex-wrap gap-2">{comparisonTypes.map(([kind, label]) => <a key={kind} href={`#${kind}`} className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">{label}</a>)}</nav>
    {comparisonTypes.map(([kind, label]) => <ComparisonPair key={kind} kind={kind} label={label} />)}
  </>;
}

type Datum = Record<string, number | string | number[]>;
function ReferenceChart({ kind, gradient = false, cornerRadius = 4, barGap = 4 }: { kind: string; gradient?: boolean; cornerRadius?: number; barGap?: number }) {
  const { theme } = useTheme();
  const domains = comparisonDomains(kind);
  const margin = { top: 0, right: 0, bottom: 0, left: 0 };
  const axisWidth = basic.has(kind) ? 32 : 40;
  const sample = nativeExample(basic.has(kind) ? "grouped" : kind, theme);
  const categoryAxis = sample.definition.axes.find((a) => a.type === "category");
  const names = categoryAxis?.categories?.map((c) => typeof c === "string" ? c : c.label ?? c.id) ?? [];
  const rows: Datum[] = basic.has(kind) ? createMarkGalleryData().map((row) => ({ ...row, interval: [18, row.bar] })) : (sample.data.value as number[]).map((_, i) => Object.fromEntries(Object.entries(sample.data).map(([key, values]) => [key, values[i]])));
  rows.forEach((row, i) => { row.name = names[i] ?? String(i + 1); row.error = [Number(row.value) - Number(row.low), Number(row.high) - Number(row.value)]; });
  const radial = ["pie", "donut", "radar", "radial"].includes(kind);
  const captions = basic.has(kind) ? [titles[kind], "44 observations · Revenue in USD", ""] : nativeExampleCaptions[kind];
  const categoryLegend = ["pie", "donut", "radial"].includes(kind);
  const legend = categoryLegend ? names : kind === "radar" ? ["Actual", "Forecast"] : ["grouped", "stacked", "percent", "horizontal"].includes(kind) ? ["Actual", "Forecast"] : [];
  const config = Object.fromEntries([...legend.map((label, i) => [categoryLegend ? String(i) : i ? "other" : "value", { label, color: colors[i] }]), [kind, { label: titles[kind] ?? captions[0], color: colors[0] }]]);
  const tooltip = <ChartTooltip cursor={false} content={<ChartTooltipContent />} />;
  const gridColor = exampleCssColors.grid[theme];
  const grid = <CartesianGrid vertical={kind === "scatter"} stroke={gridColor} strokeWidth={1} />;
  const x = <XAxis {...axis} dataKey={basic.has(kind) ? "x" : "name"} type={basic.has(kind) ? "number" : "category"} domain={domains.x} allowDataOverflow />;
  const y = <YAxis {...axis} width={axisWidth} domain={domains.y} allowDataOverflow />;
  let chart;
  if (kind === "radar") {
    chart = <RadarChart data={rows} outerRadius="80%" margin={{ top: 2, right: 2, bottom: 2, left: 2 }}><PolarGrid stroke={gridColor} radialLines polarRadius={undefined} /><PolarAngleAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} /><PolarRadiusAxis domain={[0, 40]} ticks={[10, 20, 30, 40]} tick={false} axisLine={false} />{tooltip}<Radar dataKey="value" name="Actual" stroke={colors[0]} strokeWidth={1.5} fill={colors[0]} fillOpacity={0.2} dot={{ r: 3, fill: colors[0], fillOpacity: 1, strokeWidth: 0 }} activeDot={{ r: 4, fill: colors[0], fillOpacity: 1, stroke: "var(--foreground)", strokeWidth: 1 }} isAnimationActive={false} /><Radar dataKey="other" name="Forecast" stroke={colors[1]} strokeWidth={1.5} fill={colors[1]} fillOpacity={0.2} dot={{ r: 3, fill: colors[1], fillOpacity: 1, strokeWidth: 0 }} activeDot={{ r: 4, fill: colors[1], fillOpacity: 1, stroke: "var(--foreground)", strokeWidth: 1 }} isAnimationActive={false} /></RadarChart>;
  } else if (kind === "radial") {
    chart = <RadialBarChart data={rows.map((row,i) => ({...row,fill: colors[i]}))} innerRadius="30%" outerRadius="100%" startAngle={90} endAngle={-270} barCategoryGap={2} margin={margin}><PolarAngleAxis type="number" domain={[0,40]} tick={false} />{tooltip}<RadialBar dataKey="value" background={{ fill: gridColor }} cornerRadius={4} isAnimationActive={false} /></RadialBarChart>;
  } else if (radial) {
    const data = rows.map((row, i) => ({ ...row, fill: colors[i] }));
    const total = rows.reduce((sum, row) => sum + Number(row.value), 0);
    chart = <PieChart margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>{tooltip}<Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius="100%" innerRadius={kind === "donut" ? "60%" : 0} startAngle={90} endAngle={-270} paddingAngle={kind === "donut" ? 0.025 * 180 / Math.PI : 0} stroke="none" isAnimationActive={false}>
      {kind === "donut" && <Label content={({ viewBox }) => viewBox && "cx" in viewBox ? <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle"><tspan x={viewBox.cx} dy={-5} className="fill-foreground text-3xl font-semibold">{total}</tspan><tspan x={viewBox.cx} dy={25} className="fill-muted-foreground text-xs">Visits</tspan></text> : null} />}
    </Pie></PieChart>;
  } else if (kind === "line") {
    chart = <LineChart data={rows} margin={margin}>{grid}{x}{y}{tooltip}<Line dataKey="line" type="linear" stroke={colors[0]} strokeWidth={exampleMarkStyles.line.stroke.width} dot={false} isAnimationActive={false} /></LineChart>;
  } else if (kind === "area") {
    chart = <AreaChart data={rows} baseValue={18} margin={margin}><AreaFade />{grid}{x}{y}{tooltip}<Area dataKey="area" type="linear" fill={gradient ? "url(#comparison-area-fade)" : colors[0]} fillOpacity={exampleMarkStyles.area.fill.opacity} stroke={colors[0]} strokeOpacity={exampleMarkStyles.area.stroke.opacity} strokeWidth={exampleMarkStyles.area.stroke.width} isAnimationActive={false} /></AreaChart>;
  } else if (kind === "scatter") {
    chart = <ScatterChart margin={margin}>{grid}<XAxis {...axis} dataKey="x" type="number" domain={domains.x} allowDataOverflow /><YAxis {...axis} width={axisWidth} dataKey="scatter" type="number" domain={domains.y} allowDataOverflow />{tooltip}<Scatter data={rows} fill={colors[1]} shape={(p: unknown) => <circle cx={(p as ShapeProps).cx} cy={(p as ShapeProps).cy} r={exampleMarkStyles.scatter.radius} fill={colors[1]} fillOpacity={exampleMarkStyles.scatter.fill.opacity} stroke="none" />} isAnimationActive={false} /></ScatterChart>;
  } else if (kind === "heatmap") {
    const cells = rows.map((row) => ({ ...row, x: row.category === "a" ? 0 : 1, y: row.categoryY === "morning" ? 0 : 1 }));
    chart = <ScatterChart margin={margin}><XAxis {...axis} dataKey="x" type="number" domain={[-0.5, 1.5]} ticks={[0, 1]} tickFormatter={(v) => ["Mon", "Tue"][v]} /><YAxis {...axis} width={72} dataKey="y" type="number" domain={[-0.5, 1.5]} ticks={[0, 1]} tickFormatter={(v) => ["Morning", "Afternoon"][v]} />{tooltip}<Scatter data={cells} shape={(p: unknown) => <SpecialMark kind={kind} {...p as ShapeProps} />} isAnimationActive={false} /></ScatterChart>;
  } else if (["candlestick", "ohlc", "boxplot", "errorbar"].includes(kind)) {
    chart = <ScatterChart margin={margin}>{grid}<XAxis {...axis} dataKey="position" type="number" domain={kind === "boxplot" || kind === "errorbar" ? [0.5, 4.5] : domains.x} allowDataOverflow ticks={[1, 2, 3, 4]} tickFormatter={(v) => kind === "boxplot" || kind === "errorbar" ? names[v - 1] : String(v)} /><YAxis {...axis} width={40} dataKey="value" type="number" domain={domains.y} allowDataOverflow />{tooltip}<Scatter data={rows} fill={colors[0]} shape={(p: unknown) => <SpecialMark kind={kind} {...p as ShapeProps} />} isAnimationActive={false}>{kind === "errorbar" && <ErrorBar dataKey="error" direction="y" width={10} stroke={colors[0]} strokeWidth={1} />}</Scatter></ScatterChart>;
  } else {
    const horizontal = kind === "horizontal";
    const stacked = kind === "stacked" || kind === "percent";
    chart = <BarChart data={rows} barGap={barGap} margin={margin} layout={horizontal ? "vertical" : "horizontal"} stackOffset={kind === "percent" ? "expand" : "none"} barSize={kind === "bar" ? 8 : horizontal ? 18 : 36}>
      <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke={gridColor} strokeWidth={1} />
      {horizontal ? <XAxis {...axis} type="number" domain={domains.x} allowDataOverflow /> : x}
      {horizontal ? <YAxis {...axis} width={40} dataKey="name" type="category" /> : <YAxis {...axis} width={axisWidth} domain={domains.y} allowDataOverflow tickFormatter={kind === "percent" ? (v) => `${Math.round(v * 100)}%` : undefined} />}
      {tooltip}<Bar shape={kind === "bar" ? (p: unknown) => {
        const rectangle = p as ComponentProps<typeof Rectangle>;
        return Number(rectangle.height) === 0 ? <g /> : <Rectangle {...rectangle} />;
      } : undefined} dataKey={kind === "bar" ? "interval" : "value"} fill={colors[0]} fillOpacity={kind === "bar" ? exampleMarkStyles.bar.fill.opacity : 1} stroke={kind === "bar" ? colors[0] : "none"} strokeWidth={kind === "bar" ? exampleMarkStyles.bar.stroke.width : 0} strokeOpacity={kind === "bar" ? exampleMarkStyles.bar.stroke.opacity : 1} radius={stacked ? 0 : horizontal ? [0, cornerRadius, cornerRadius, 0] : [cornerRadius, cornerRadius, 0, 0]} stackId={stacked ? "total" : undefined} isAnimationActive={false} />
      {kind !== "bar" && <Bar dataKey="other" fill={colors[1]} radius={horizontal ? [0, cornerRadius, cornerRadius, 0] : [cornerRadius, cornerRadius, 0, 0]} stackId={stacked ? "total" : undefined} isAnimationActive={false} />}
    </BarChart>;
  }
  return <div className="p-4 sm:p-6"><div data-reference-chart={kind} className="relative h-[360px] sm:h-[420px] rounded-xl border bg-card text-card-foreground shadow-sm">
    <header className={`absolute inset-x-6 top-6 ${radial ? "text-center" : ""}`}><h3 className="text-base font-semibold tracking-tight">{captions[0]}</h3><p className="mt-1 text-sm text-muted-foreground">{captions[1]}</p></header>
    <ChartContainer config={config} className={`absolute inset-x-6 top-[92px] aspect-auto [&_svg.recharts-surface]:overflow-visible ${radial ? "h-[calc(100%-192px)]" : kind === "heatmap" ? "h-[calc(100%-210px)]" : basic.has(kind) ? "h-[calc(100%-110px)]" : "h-[calc(100%-158px)]"}`}>{chart}</ChartContainer>
    {kind === "heatmap" && <div className="absolute bottom-12 left-24 right-6 text-xs"><span>Intensity</span><div className="my-1 h-2 rounded-full" style={{ background: `linear-gradient(to right in srgb-linear, ${colors[2]}, ${colors[3]})` }} /><div className="flex justify-between"><span>0</span><span>100</span></div></div>}
    {!!legend.length && <ul className="absolute inset-x-4 bottom-12 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">{legend.map((label, i) => <li className="flex items-center gap-2" key={label}><span className="size-2 rounded-sm" style={{ background: colors[kind === "scatter" ? 1 : i] }} />{label}</li>)}</ul>}
    {captions[2] && <p className="absolute inset-x-4 bottom-5 text-center text-xs text-muted-foreground">{captions[2]}</p>}
  </div></div>;
}

type ShapeProps = { cx?: number; cy?: number; payload?: Datum };
function SpecialMark({ kind, cx = 0, cy = 0, payload = {} }: ShapeProps & { kind: string }) {
  const plot = usePlotArea();
  if (!plot) return <g />;
  if (kind === "heatmap") {
    return <rect x={cx - plot.width / 4} y={cy - plot.height / 4} width={plot.width / 2} height={plot.height / 2} fill={heatColor(Number(payload.intensity))} />;
  }
  // Native financial/statistical marks use 1px strokes; box fill alpha is 0.35
  // in src/native_marks.rs. Scatter has no visible stroke without an explicit color.
  if (kind === "errorbar") return <path d={`M${cx - 5},${cy}H${cx + 5}`} stroke={colors[0]} />;
  const y = (field: string) => plot.y + plot.height * (1 - Number(payload[field]) / 50);
  const low = y("low"), high = y("high");
  const open = y(kind === "boxplot" ? "q1" : "open");
  const close = y(kind === "boxplot" ? "q3" : "value");
  const color = kind === "boxplot" ? colors[0] : Number(payload.value) >= Number(payload.open) ? exampleCssColors.positive : exampleCssColors.negative;
  return <g stroke={color} fill={color} strokeWidth={1}>
    <path d={`M${cx},${high}V${low}`} />
    {kind === "ohlc" ? <path d={`M${cx - 10},${open}H${cx}M${cx},${close}H${cx + 10}`} /> : <rect x={cx - (kind === "boxplot" ? 16 : 10)} y={Math.min(open, close)} width={kind === "boxplot" ? 32 : 20} height={Math.max(1, Math.abs(close - open))} fillOpacity={kind === "boxplot" ? 0.35 : 1} />}
    {kind === "boxplot" && <path d={`M${cx - 16},${cy}H${cx + 16}M${cx - 8},${high}H${cx + 8}M${cx - 8},${low}H${cx + 8}`} />}
  </g>;
}

function AreaFade() {
  const plot = usePlotArea();
  return plot && <defs><linearGradient id="comparison-area-fade" x1={0} x2={0} y1={plot.y} y2={plot.y + plot.height} gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor={colors[0]} stopOpacity={1} /><stop offset="100%" stopColor={colors[0]} stopOpacity={0.08} /></linearGradient></defs>;
}
