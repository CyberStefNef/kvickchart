import {
  Fragment, memo, useEffect, useRef, useState, type ComponentProps, type ReactElement, type ReactNode,
} from "react";
import { useSelector } from "@tanstack/react-store";
import type { AxisCategory, AxisId, ChartData, ChartDefinitionInput, ChartRowOf } from "@kvickchart/core";
import { Chart, useChartRendererInput, useChartSeries } from "../chart.tsx";
import { shouldRunDevelopmentDiagnostics } from "../internal/runtime-status.ts";
import { useChartAxisDomain } from "../axis-domain.ts";
import { useKvickChart, type KvickChartReactInstance, type UseKvickChartOptions } from "../runtime.ts";
import { useAxisLane } from "./axis-lane.ts";
import { categoryColors, KvickChartCategoryLegend, KvickChartColorLegend, KvickChartLegend } from "./legend.tsx";
import { KvickChartLineNames, namedLines, useNameLane } from "./line-names.tsx";
import { useSurroundingColors } from "./page-theme.ts";
import { KvickChartDataTable, KvickChartSeriesPanel, Panel, type SeriesVisibility } from "./panels.tsx";
import type { UseWasmStreamResult } from "../use-wasm-stream.ts";
import { cx } from "./shared.ts";
import { KvickChartStatus } from "./status.tsx";
import { KvickChartTooltip, KvickChartTooltipContent } from "./tooltip.tsx";

type AnyChart = ComponentProps<typeof Chart.Root>["chart"] & Pick<KvickChartReactInstance<any, any>, "data" | "ids" | "modelAtom" | "setBaseTheme"> &
  Parameters<typeof useChartAxisDomain>[0]["chart"];

/** How `KvickChart` looks and behaves. It also takes the props of a `div`. */
export type KvickChartViewProps = Omit<ComponentProps<typeof Chart.Root>, "chart" | "asChild" | "ref"> & {
  /** Says what the chart shows, for screen readers. */
  readonly "aria-label": string;
  /**
   * Leave it out to match the page. `"light"` and `"dark"` use fixed colors, and
   * `"system"` follows the operating system.
   */
  readonly theme?: "light" | "dark" | "system";
  /**
   * `"auto"` writes the names of up to eight lines at their ends if there is room, and otherwise
   * shows a legend once there are two series and a searchable panel above twelve.
   * Pass an element, such as `<KvickChartLegend className="…" />`, for your own.
   */
  readonly legend?: "auto" | "compact" | "panel" | false | ReactElement;
  /** Pass `<KvickChartTooltip formatValue={…} />` or another element, or `false` for none. */
  readonly tooltip?: false | ReactElement;
  /** Pass `<KvickChartStatus empty="…" />` to change the messages. */
  readonly status?: ReactElement;
  /**
   * The visible range of the first x axis; the chart fits its data without one. Times are epoch
   * milliseconds. Give charts the same `xRange` and `onXRangeChange` to link them.
   */
  readonly xRange?: readonly [number, number];
  /** Called when the reader zooms or moves the x axis, and with `undefined` after a reset. */
  readonly onXRangeChange?: (range: readonly [number, number] | undefined) => void;
  /** How the panes share the height, by their IDs: `{ price: 3, volume: 1 }`. Defaults to 1 each. */
  readonly paneSizes?: Readonly<Record<string, number>>;
  /** Pixels for the numbers beside each vertical axis. Fits them by default. */
  readonly axisLaneSize?: number;
  /** Zoom, drag, hover, and other props of `Chart.Surface`. */
  readonly surfaceProps?: Omit<ComponentProps<typeof Chart.Surface>, "aria-label">;
  /** Replaces the data table when the browser does not hold the values. */
  readonly dataView?: ReactNode;
  /** The button for the data table, on touch screens and for keyboards. `false` leaves it out. */
  readonly dataButton?: boolean;
};

type WithChart = {
  /** The result of `useKvickChart`, when you need the chart's commands. */
  readonly chart: AnyChart;
  readonly stream?: never;
  readonly data?: never;
  readonly definition?: never;
  readonly initialState?: never;
  readonly onChartEvent?: never;
};
type WithData<Definition extends ChartDefinitionInput<any>> =
  Pick<UseKvickChartOptions<ChartRowOf<Definition>, any, Definition>, "initialState" | "onChartEvent"> & {
    readonly chart?: never;
    readonly stream?: never;
    readonly data: ChartData<ChartRowOf<Definition>>;
    readonly definition: Definition;
  };
type WithStream<Definition extends ChartDefinitionInput<any>> =
  Omit<WithData<Definition>, "data" | "stream"> & {
    /** The result of `useWasmStream`. The chart then also shows loading, errors, and a retry button. */
    readonly stream: UseWasmStreamResult<any>;
    readonly data?: never;
  };

/** Props for `KvickChart`: a `definition` with `data` or a `stream`, or a `chart` from `useKvickChart`. */
export type KvickChartProps<Definition extends ChartDefinitionInput<any> = ChartDefinitionInput<any>> =
  KvickChartViewProps & (WithChart | WithData<Definition> | WithStream<Definition>);

/**
 * A finished chart with axes, tooltip, legend, zoom, keyboard control, and a data table.
 * It needs `import "@kvickchart/react/styles.css"` once in your app.
 *
 * Create `data` and `definition` outside the component or in `useMemo`.
 */
export function KvickChart<const Definition extends ChartDefinitionInput<any>>(props: KvickChartProps<Definition>) {
  if (props.chart) return <ChartView {...props} />;
  if (props.stream) return <ChartWithStream {...props} />;
  return <ChartWithData {...props} />;
}

function ChartWithStream({ stream, children, ...props }: KvickChartViewProps & WithStream<any>) {
  const { data, source, loading, error, retry } = stream;
  const problem = error && (
    <>
      <span>Loading failed</span>
      <button type="button" className="kvick-retry" title={error.message} onClick={retry}>Try again</button>
    </>
  );
  // The same box as the chart, so that the page does not jump.
  if (!data) {
    const { className, style, id, theme, "aria-label": label } = props;
    return (
      <div
        className={cx("kvick-frame", className)} style={style} id={id} data-kvick-theme={theme}
        data-slot="kvick-chart-stream" role="group" aria-label={label}
      >
        {(error || loading) && (
          <div className="kvick-status" role={error ? "alert" : "status"}>{problem ?? "Loading data…"}</div>
        )}
      </div>
    );
  }
  return (
    <ChartWithData {...props} data={data} expectedRows={loading ? -1 : source?.columns[0]?.length}>
      {problem && <div className="kvick-notice" role="alert">{problem}</div>}
      {loading && <div className="kvick-notice" data-kvick-loading="" role="status">Loading…</div>}
      {children}
    </ChartWithData>
  );
}

function ChartWithData({ data, definition, initialState, onChartEvent, expectedRows, ...props }:
  KvickChartViewProps & WithData<any> & { readonly expectedRows?: number }) {
  const chart = useKvickChart({ data, definition, initialState, onChartEvent } as UseKvickChartOptions<any>);
  useZoomNearData(chart as unknown as AnyChart, !props.xRange || !!props.onXRangeChange, expectedRows);
  return <ChartView {...props} chart={chart as unknown as AnyChart} />;
}

/**
 * A zoom stays when the data changes. If none of the new data is inside it, such as after choosing
 * another month, the chart would be blank, so it then shows all of the new data.
 */
function useZoomNearData(chart: AnyChart, enabled: boolean, expectedRows?: number) {
  const before = useRef<Range>(undefined);
  useEffect(() => {
    let checked: unknown;
    const check = () => {
      const { data, model, ids } = chart;
      if (data === checked) return;
      checked = data;
      // The part of a stream that has arrived so far says nothing about the rest.
      if (expectedRows !== undefined && data.rowCount !== expectedRows) return;
      const axis = model.definition.axes.find(({ dimension }) => dimension === "x")?.id;
      if (axis === undefined) return;
      const domains = model.definition.series.flatMap(({ x, xAxis }) => (xAxis === axis && data.fields.get(x)?.domain) || []);
      if (!domains.length) return;
      const next: Range = [Math.min(...domains), Math.max(...domains)];
      const view = chart.resolvedStore.state.axisDomains[ids.axes[axis]!];
      const lost = view?.source === "fixed" && before.current
        && overlaps(view.domain, before.current) && !overlaps(view.domain, next);
      before.current = next;
      if (lost && enabled) void chart.followAxisData(ids.axes[axis]!);
    };
    check();
    const subscription = chart.resolvedStore.subscribe(check);
    return () => subscription.unsubscribe();
  }, [chart, enabled, expectedRows]);
}
type Range = readonly [number, number];
const overlaps = (left: Range, right: Range) => left[0] <= right[1] && right[0] <= left[1];

const polarTypes = ["pie", "radar", "radial", "polar-bar"];
/** The most series that a list of names can hold. */
const longestLegend = 12;
/** Up to that many points, a chart uses all pixels of a sharp screen. */
const mostSharpPoints = 20_000;
const titleLane = 20;
const horizontalTickLane = 28;

type ChartViewProps = KvickChartViewProps & { readonly chart: AnyChart };

/** A shared range changes with every frame of a zoom in another chart, which leaves the rest of this one as it is. */
function ChartView({ xRange, onXRangeChange, ...props }: ChartViewProps) {
  const { chart } = props;
  const xAxis = chart.model.definition.axes.find(({ dimension }) => dimension === "x")?.id;
  // Round charts have no x axis, and then the empty ID matches none.
  useChartAxisDomain({
    chart, axisId: (xAxis === undefined ? "" : chart.ids.axes[xAxis]) as AxisId,
    domain: xAxis === undefined ? undefined : xRange, onDomainChange: onXRangeChange,
  });
  return <ChartFrame {...props} />;
}

const ChartFrame = memo(function ChartFrame({
  chart, theme, legend = "auto", tooltip, status, axisLaneSize, surfaceProps, dataView, dataButton = true, className, children,
  paneSizes, "aria-label": label, ...props
}: Omit<ChartViewProps, "xRange" | "onXRangeChange">) {
  const root = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<"data" | "help" | "series">();
  const [savedVisibility, setSavedVisibility] = useState<SeriesVisibility>();
  const model = useSelector(chart.modelAtom);
  const renderStatus = useSelector(chart.resolvedStore, (state) => state.status.renderStatus);
  const { ids } = chart;
  const { series, axes } = model.definition;
  const polar = series.length > 0 && series.every(({ type }) => polarTypes.includes(type));
  /** What is round has its pane for itself, without axes. */
  const roundIn = (pane: string) => series.find((mark) => mark.pane === pane && polarTypes.includes(mark.type));
  useSurroundingColors(
    root, chart, Math.max(series.length, ...axes.map((axis) => axis.categories?.length ?? 0)), theme, className,
  );
  useMissingStylesWarning(root);

  const lines = legend === "auto" ? namedLines(model.definition) : [];
  const nameLane = useNameLane(root, lines.map((id) => model.seriesById.get(id)?.label ?? id));

  // Radar charts and polar bars have names around them.
  const polarRoom = ({ type }: { readonly type: string }) => type === "radar" || type === "polar-bar" ? 48 : 12;

  // Plots on one time axis are read together, with a line through all of them.
  const stacked = model.paneOrder.length > 1;
  const readLane = useAxisLane(axisLaneSize);
  const lane = useSelector(chart.resolvedStore, (state) => readLane(state.renderInput));
  // Four times the pixels cost little until a chart has many rows. Once it does, it stays with fewer.
  const dense = useRef(false);
  dense.current = useSelector(chart.resolvedStore, (state) =>
    dense.current || (state.renderInput?.data.rowCount ?? 0) * series.length > mostSharpPoints);
  /** The axes with numbers at this pane. Stacked plots share those of an x axis at the outer one. */
  const labeledAxes = (pane: string) => {
    if (roundIn(pane)) return [];
    const { xAxes, yAxes } = model.panesById.get(pane)!;
    return [...yAxes, ...xAxes.filter((axis) => {
      const sharing = model.paneOrder.filter((other) => !roundIn(other) && model.panesById.get(other)!.xAxes.includes(axis));
      return pane === sharing[model.axesById.get(axis)!.side === "top" ? 0 : sharing.length - 1];
    })];
  };
  const axesOn = (pane: string, side: string) =>
    labeledAxes(pane).filter((axis) => model.axesById.get(axis)!.side === side).length;
  // Titles only take room on sides that have one.
  const titleRoom = (side: string) => axes.some((axis) => axis.side === side && axis.label) ? titleLane : 0;
  // The same for every pane, so that stacked plots stay aligned.
  const beside = (side: string) =>
    Math.max(side === "right" && nameLane ? nameLane : 16, ...model.paneOrder.map((pane) => axesOn(pane, side) * (lane + titleRoom(side))));
  const along = (pane: string, side: string, least: number) => {
    const round = roundIn(pane);
    if (round) return polarRoom(round);
    const count = axesOn(pane, side);
    return Math.max(least, count && count * horizontalTickLane + titleRoom(side));
  };
  // `paneSizes` compares the plots themselves, whatever stands above and below them.
  const outside = model.paneOrder.map((pane) => along(pane, "top", 12) + along(pane, "bottom", 16));
  const sizes = model.paneOrder.map((pane) => paneSizes?.[pane] ?? 1);
  const total = (numbers: readonly number[]) => numbers.reduce((sum, number) => sum + number, 0);
  const rows = sizes.map((size, index) =>
    `calc(${outside[index]}px + (100% - ${total(outside)}px) * ${size / total(sizes)})`);
  const closePanel = () => {
    setPanel(undefined);
    root.current?.querySelector("canvas")?.focus({ preventScroll: true });
  };
  return (
    <Chart.Root
      data-slot="kvick-chart"
      data-render-status={renderStatus}
      {...props}
      ref={root}
      chart={chart}
      data-kvick-theme={theme}
      className={cx("kvick-frame", className)}
    >
      <Chart.Surface
        data-slot="kvick-chart-surface"
        {...(polar ? { dragPan: false, wheelZoom: false } : {})}
        pixelRatio={dense.current ? 1 : "device"}
        hoverScope={stacked ? "axis" : "pane"}
        {...surfaceProps}
        aria-label={label}
        className={cx("kvick-surface", surfaceProps?.className)}
        onViewDataRequest={() => { setPanel("data"); surfaceProps?.onViewDataRequest?.(); }}
        onKeyboardHelpRequest={() => { setPanel("help"); surfaceProps?.onKeyboardHelpRequest?.(); }}
      />
      <div
        className="kvick-panes"
        style={{ gridTemplateRows: rows.join(" ") }}
      >
        {model.paneOrder.map((id) => {
          const pane = model.panesById.get(id)!;
          const round = roundIn(id);
          return (
            <Chart.Pane
              key={id}
              id={ids.panes[id]!}
              className="kvick-pane"
              style={{ padding: round ? polarRoom(round) : `${along(id, "top", 12)}px ${beside("right")}px ${along(id, "bottom", 16)}px ${beside("left")}px` }}
            >
              <Chart.Plot className="kvick-plot" data-slot="kvick-chart-frame-plot">
                {pane.xAxes.map((axis) => <Chart.SelectionOverlay key={axis} axisId={ids.axes[axis]!} />)}
              </Chart.Plot>
            </Chart.Pane>
          );
        })}
      </div>
      {model.paneOrder.flatMap((id) => {
        const labeled = labeledAxes(id);
        return labeled.map((axis) => {
          const { dimension, side } = model.axesById.get(axis)!;
          const horizontal = dimension === "x";
          const lanes = {
            axisId: ids.axes[axis]!, paneId: ids.panes[id]!,
            tickLaneSize: horizontal ? horizontalTickLane : lane, labelLaneSize: titleRoom(side),
          };
          // Several x axes on one side share the outer lane for titles. Each value axis has its own.
          const sameSide = labeled.filter((other) => model.axesById.get(other)?.side === side);
          const hasTitle = titleRoom(side) > 0 && (!horizontal || sameSide[sameSide.length - 1] === axis);
          return (
            <Fragment key={`${id}:${axis}`}>
              <Chart.AxisTicks {...lanes} className="kvick-axis-numbers" />
              {hasTitle && <Chart.AxisLabel {...lanes} className={cx("kvick-axis-title", !horizontal && "kvick-axis-title-vertical")} />}
            </Fragment>
          );
        });
      })}
      {model.paneOrder.map((id) => {
        const round = roundIn(id);
        return round?.type === "radar" && <KvickChartRadarLabels key={id} seriesId={round.id} />;
      })}
      {nameLane && <KvickChartLineNames seriesIds={lines} />}
      <Chart.InteractionOverlay className="kvick-selection" data-slot="kvick-chart-interaction-overlay" />
      <Chart.Cursor aria-hidden="true" guide={stacked ? "auto" : "none"} className="kvick-cursor" data-slot="kvick-chart-cursor" />
      {status ?? <KvickChartStatus />}
      {tooltip === false ? null : tooltip ?? <KvickChartTooltip />}
      <div className="kvick-footer">
        <Legend kind={nameLane ? false : legend} chart={chart} openPanel={() => setPanel("series")} />
        {dataButton && (
          <button type="button" className="kvick-button kvick-data-button" onClick={() => setPanel("data")}>View data</button>
        )}
      </div>
      {panel === "help" && (
        <Panel label="Chart keyboard help" title={<strong>Keyboard shortcuts</strong>} closeLabel="Close help" onClose={closePanel}>
          <dl className="kvick-panel-body kvick-shortcuts">
            {[...shortcuts, ...(surfaceProps?.pinning ? [["P", "Pin the reading"]] : [])].map(([keys, action]) => <Fragment key={keys}><dt>{keys}</dt><dd>{action}</dd></Fragment>)}
          </dl>
        </Panel>
      )}
      {panel === "series" && <KvickChartSeriesPanel onClose={closePanel} saved={savedVisibility} onSavedChange={setSavedVisibility} />}
      {panel === "data" && (
        <KvickChartDataTable
          onClose={closePanel}
          unavailable={dataView ?? <>
            <div>The values of this chart stay in the renderer. Explore the chart or pin a reading to see exact values here.</div>
            <KvickChartTooltipContent />
          </>}
        />
      )}
      {children}
    </Chart.Root>
  );
}, sameProps);

/** Objects written inline, such as `style={{ height: 320 }}`, are new each time with the same content. */
function sameProps(previous: object, next: object): boolean {
  return sameEntries(previous, next, (left, right, name) => Object.is(left, right) ||
    (["style", "surfaceProps", "paneSizes"].includes(name) && isObject(left) && isObject(right) && sameEntries(left, right, Object.is)));
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

function sameEntries(previous: object, next: object, same: (left: unknown, right: unknown, name: string) => boolean): boolean {
  const names = Object.keys(next);
  return names.length === Object.keys(previous).length && names.every((name) =>
    name in previous && same(previous[name as keyof typeof previous], next[name as keyof typeof next], name));
}

const shortcuts = [
  ["Enter", "Start exploring"],
  ["Arrow keys", "Go from value to value"],
  ["+ and −", "Zoom"],
  ["Ctrl or ⌘ with arrows", "Move the view"],
  ["0", "Reset the view"],
  ["S", "Select a range"],
  ["Shift + Enter", "Show the data as a table"],
  ["Escape", "Stop"],
] as const;

function Legend({ kind, chart, openPanel }: {
  kind: NonNullable<KvickChartViewProps["legend"]>; chart: AnyChart; openPanel: () => void;
}) {
  const palette = useChartRendererInput((input) => input?.definition.theme?.palette);
  const cellColors = useChartRendererInput((input) => input?.definition.theme?.marks?.heatmap?.colors);
  const styles = useChartSeries();
  if (typeof kind === "object") return kind;
  if (kind === false) return null;
  const { series, axes } = chart.model.definition;
  if (kind === "panel" || (kind === "auto" && series.length > longestLegend)) {
    return <button type="button" className="kvick-button kvick-series-button" onClick={openPanel}>Series</button>;
  }
  if (kind === "compact" || series.length > 1) return <KvickChartLegend />;
  const only = series[0];
  if (only?.type === "pie" || only?.type === "radial") {
    const categories: readonly AxisCategory[] = axes.find(({ id }) => id === only.xAxis)?.categories ?? [];
    const colors = only.colors?.length ? only.colors : palette && categoryColors(categories.length, palette);
    return colors ? <KvickChartCategoryLegend categories={categories} colors={colors} /> : null;
  }
  if (only?.type === "heatmap" && only.colorScale?.domain) {
    const { domain } = only.colorScale;
    const colors = only.colorScale.colors?.length ? only.colorScale.colors : cellColors;
    return colors?.length ? <KvickChartColorLegend domain={domain} colors={colors} label={styles[only.id]?.label} /> : null;
  }
  return null;
}

/** The names of the categories around a radar chart. `KvickChart` adds them itself. */
export function KvickChartRadarLabels({ seriesId }: { readonly seriesId: string }) {
  const definition = useChartRendererInput((input) => input?.definition);
  const plotRects = useChartRendererInput((input) => input?.plotRects);
  const series = definition?.series.find(({ id }) => id === seriesId);
  if (series?.type !== "radar") return null;
  const plot = plotRects?.find(({ paneId }) => paneId === series.pane);
  const categories = definition?.axes.find(({ id }) => id === series.xAxis)?.categories ?? [];
  if (!plot) return null;
  const radius = Math.max(0, Math.min(plot.width, plot.height) / 2 - 2) * (series.outerRadius ?? 0.8) + 12;
  // Names that lie on top of each other help nobody.
  const room = (2 * Math.PI * radius) / categories.length;
  const every = room < 24 ? Math.ceil(48 / room) : 1;
  const shown = Number.isFinite(every) ? Math.floor(categories.length / every) : 0;
  return (
    <div className="kvick-radar-labels">
      {Array.from({ length: shown }, (_, place) => {
        const index = place * every;
        const category = categories[index]!;
        const angle = (series.startAngle ?? -Math.PI / 2) + (Math.PI * 2 * index) / categories.length;
        const cosine = Math.cos(angle);
        const shift = Math.abs(cosine) < 0.01 ? -50 : cosine > 0 ? 0 : -100;
        return (
          <span
            key={index}
            style={{
              left: plot.x + plot.width / 2 + radius * cosine,
              top: plot.y + plot.height / 2 + radius * Math.sin(angle),
              transform: `translate(${shift}%, -50%)`,
            }}
          >
            {typeof category === "string" ? category : category.label ?? category.id}
          </span>
        );
      })}
    </div>
  );
}

let warned = false;
/** Without the stylesheet the parts end up below each other, which does not explain itself. */
function useMissingStylesWarning(root: { readonly current: HTMLElement | null }) {
  useEffect(() => {
    if (warned || !shouldRunDevelopmentDiagnostics()) return;
    // A development server can add styles shortly after the first drawing.
    const timer = setTimeout(() => {
      if (!root.current || getComputedStyle(root.current).getPropertyValue("--kvick-styles").trim()) return;
      warned = true;
      console.error('KvickChart: the styles are missing. Add import "@kvickchart/react/styles.css" to your app.');
    }, 1000);
    return () => clearTimeout(timer);
  }, [root]);
}
