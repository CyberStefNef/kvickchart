import { Fragment, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import type { NormalizedAxisDefinition, RendererPickItem } from "@kvickchart/core";
import { useChartInspection, useChartRendererInput, useChartSeries } from "../chart.tsx";
import { ChartTooltip, type ChartTooltipProps } from "../tooltip.tsx";
import type { KvickChartIcons } from "./legend.tsx";
import { cssColor, cx, formatAxisValue, formatShare, pageLength } from "./shared.ts";

/** Props for `KvickChartTooltipContent`. */
export type KvickChartTooltipContentProps = Omit<ComponentProps<"div">, "content"> & {
  readonly formatSeriesLabel?: (seriesId: string, label: string) => ReactNode;
  readonly formatValue?: (value: number, item: RendererPickItem, axis: NormalizedAxisDefinition | undefined) => ReactNode;
  /** Formats the first line, which is the time or the x value. */
  readonly formatX?: (value: number, axis: NormalizedAxisDefinition | undefined) => ReactNode;
  readonly hideLabel?: boolean;
  readonly hideIndicator?: boolean;
  readonly indicator?: "dot" | "line" | "dashed";
  readonly icons?: KvickChartIcons;
  readonly locale?: string;
  /** Readings shown at once. A pinned tooltip has buttons for the rest. */
  readonly pageSize?: number;
};

/** Props for `KvickChartTooltip`: how to format the readings and where to put the box. */
export type KvickChartTooltipProps = KvickChartTooltipContentProps &
  Partial<Pick<ChartTooltipProps, "position" | "offset" | "smooth" | "animationDuration" | "content" | "open" | "anchor">>;

/** The box with the readings under the pointer. `content` replaces them with your own. */
export function KvickChartTooltip({
  className, content, formatSeriesLabel, formatValue, formatX, hideLabel, hideIndicator, indicator, icons, locale,
  pageSize, ...props
}: KvickChartTooltipProps) {
  const inspection = useChartInspection();
  return (
    <ChartTooltip
      {...props}
      className={cx("kvick-tooltip", className)}
      content={<>
        {inspection.pinned && (
          <div className="kvick-between kvick-quiet">
            <span>Pinned reading</span>
            <button
              type="button"
              aria-label="Unpin chart reading"
              className="kvick-unpin"
              onClick={(event) => {
                const canvas = event.currentTarget.closest('[data-slot="kvick-chart"], .kvick-chart')?.querySelector("canvas");
                inspection.setEmphasizedSeries(undefined);
                inspection.clearPinned();
                canvas?.focus({ preventScroll: true });
              }}
            >
              ×
            </button>
          </div>
        )}
        {content ?? (
          <KvickChartTooltipContent
            {...{ formatSeriesLabel, formatValue, formatX, hideLabel, hideIndicator, indicator, icons, locale, pageSize }}
          />
        )}
      </>}
    />
  );
}

/** Marks with several values per point show a list instead of a single number. */
const listedValues: Partial<Record<RendererPickItem["mark"], readonly (readonly [key: string, label: string])[]>> = {
  interval: [["start", "Start"], ["end", "End"]],
  boxplot: [["low", "Low"], ["q1", "Lower quartile"], ["median", "Median"], ["q3", "Upper quartile"], ["high", "High"]],
  candlestick: [["open", "Open"], ["high", "High"], ["low", "Low"], ["close", "Close"]],
  ohlc: [["open", "Open"], ["high", "High"], ["low", "Low"], ["close", "Close"]],
  errorbar: [["value", "Value"], ["low", "Low"], ["high", "High"]],
};

/** The readings alone, for a panel of your own. */
export function KvickChartTooltipContent({
  className, formatSeriesLabel, formatValue, formatX, hideLabel = false, hideIndicator = false, indicator = "dot",
  icons, locale, pageSize = 12, ...props
}: KvickChartTooltipContentProps) {
  const inspection = useChartInspection();
  const definition = useChartRendererInput((input) => input?.definition);
  const styles = useChartSeries();
  const seriesById = useMemo(() => new Map(definition?.series.map((series) => [series.id, series])), [definition]);
  const axesById = useMemo(() => new Map(definition?.axes.map((axis) => [axis.id, axis])), [definition]);
  const hover = inspection.result;
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [inspection.pinned, hover.active ? hover.x : undefined]);
  if (!hover.active || !hover.items.length) return null;

  const isHorizontal = (item: RendererPickItem) => {
    const series = seriesById.get(item.seriesId);
    return series?.type === "bar" && series.orientation === "horizontal";
  };
  const size = pageLength(pageSize, 12);
  const pageCount = Math.ceil(hover.items.length / size);
  const currentPage = inspection.pinned ? Math.min(page, pageCount - 1) : 0;
  const start = currentPage * size;

  const first = hover.items[0]!;
  const headerAxis = axesById.get(isHorizontal(first) ? first.yAxisId : first.xAxisId);
  const headerValue = isHorizontal(first) ? first.y : hover.x;
  const header = formatX
    ? formatX(headerValue, headerAxis)
    : first.mark === "heatmap"
      ? `${formatAxisValue(first.x, headerAxis, locale)} · ${formatAxisValue(first.y, axesById.get(first.yAxisId), locale)}`
      : `${headerAxis?.type === "number" ? `${headerAxis.label ?? "x"} ` : ""}${formatAxisValue(headerValue, headerAxis, locale)}`;

  const reading = (item: RendererPickItem) => {
    const horizontal = isHorizontal(item);
    const axis = axesById.get(horizontal || item.mark === "interval" ? item.xAxisId : item.yAxisId);
    const value = item.values?.value ?? (horizontal ? item.x : item.y);
    const color = cssColor(item.color ?? styles[item.seriesId]?.color);
    const name = styles[item.seriesId]?.label ?? item.seriesId;
    const Icon = icons?.[item.seriesId];
    const listed = listedValues[item.mark];
    const text = formatValue
      ? formatValue(value, item, axis)
      : listed
        ? (
          <span className="kvick-value-list">
            {listed.filter(([key]) => item.values?.[key] !== undefined).map(([key, label]) => (
              <Fragment key={key}>
                <span className="kvick-quiet">{label}</span>
                <span className="kvick-value">{formatAxisValue(item.values![key]!, axis, locale)}</span>
              </Fragment>
            ))}
          </span>
        )
        : item.mark === "bar" && item.values
          ? <BarValue item={item} axis={axis} locale={locale} />
          : <span className="kvick-value">{formatAxisValue(value, item.mark === "heatmap" ? undefined : axis, locale)}</span>;
    return <>
      <div className="kvick-reading">
        {Icon
          ? <Icon className="kvick-icon" />
          : !hideIndicator && (
            <span
              aria-hidden="true"
              className={`kvick-indicator kvick-indicator-${indicator}`}
              style={{ backgroundColor: indicator === "dashed" ? undefined : color, borderColor: color }}
            />
          )}
        <span className="kvick-reading-label">{formatSeriesLabel ? formatSeriesLabel(item.seriesId, name) : name}</span>
        {!listed && text}
      </div>
      {listed && <div className="kvick-reading-list">{text}</div>}
      {item.mark === "pie" && item.values?.fraction !== undefined && (
        <div className="kvick-between kvick-quiet">
          <span>Share</span>
          <span className="kvick-value">{formatShare(item.values.fraction, locale)}</span>
        </div>
      )}
    </>;
  };

  return (
    <div {...props} className={cx("kvick-readings", className)}>
      {!hideLabel && <div className="kvick-readings-title">{header}</div>}
      {hover.items.slice(start, start + size).map((item) => {
        const key = `${item.seriesId}:${item.index}`;
        if (!inspection.pinned) return <div key={key}>{reading(item)}</div>;
        const emphasize = () => inspection.setEmphasizedSeries(item.seriesId);
        const release = () => inspection.setEmphasizedSeries(undefined);
        return (
          <button
            key={key}
            type="button"
            aria-label={`Highlight ${styles[item.seriesId]?.label ?? item.seriesId}`}
            className="kvick-pinned-reading"
            data-dimmed={inspection.emphasizedSeriesId && inspection.emphasizedSeriesId !== item.seriesId ? "" : undefined}
            onFocus={emphasize} onBlur={release} onPointerEnter={emphasize} onPointerLeave={release} onClick={emphasize}
          >
            {reading(item)}
          </button>
        );
      })}
      {pageCount > 1 && (
        <div className="kvick-reading-pages kvick-quiet" data-slot="kvick-chart-reading-pages">
          <span>Readings {start + 1}–{Math.min(start + size, hover.items.length)} of {hover.items.length}</span>
          {inspection.pinned
            ? (
              <div className="kvick-between">
                <button type="button" className="kvick-button" aria-label="Previous readings" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
                <button type="button" className="kvick-button" aria-label="Next readings" disabled={currentPage === pageCount - 1} onClick={() => setPage(currentPage + 1)}>Next</button>
              </div>
            )
            : <div>Press P to pin and browse all readings.</div>}
        </div>
      )}
    </div>
  );
}

/** The value of one bar. In a percent stack, its share of the total comes below. */
function BarValue({ item, axis, locale }: {
  item: RendererPickItem; axis: NormalizedAxisDefinition | undefined; locale: string | undefined;
}) {
  const { value, stackStart, stackEnd } = item.values ?? {};
  const percent = axis?.format.notation === "percent";
  // The reading is the original value, so the axis format for shares does not fit it.
  const valueAxis = percent ? { ...axis, format: { ...axis.format, notation: "standard" as const } } : axis;
  return (
    <span className="kvick-value">
      {formatAxisValue(value ?? item.y, valueAxis, locale)}
      {percent && stackStart !== undefined && stackEnd !== undefined && (
        <span className="kvick-share kvick-quiet">{formatShare(stackEnd - stackStart, locale)}</span>
      )}
    </span>
  );
}
