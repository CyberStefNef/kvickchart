import type { ComponentProps, ComponentType } from "react";
import { DEFAULT_SERIES_PALETTE, type AxisCategory, type Color } from "@kvickchart/core";
import { useSelector } from "@tanstack/react-store";
import { useChartInspection, useChartSeries, useKvickChartInstance } from "../chart.tsx";
import { cssColor, cx } from "./shared.ts";

/** Icons by series ID, instead of a colored square. */
export type KvickChartIcons = Readonly<Record<string, ComponentType<{ className?: string }>>>;

/** Props for `KvickChartLegend`. */
export type KvickChartLegendProps = ComponentProps<"div"> & {
  /** Lets a click hide and show a series. Defaults to true. */
  readonly interactive?: boolean;
  readonly icons?: KvickChartIcons;
};

/** The names and colors of all series. A click hides or shows one. */
export function KvickChartLegend({ className, interactive = true, icons, ...props }: KvickChartLegendProps) {
  const { chart, series, itemProps } = useLegendItems(interactive);
  return (
    <div aria-label="Chart legend" data-slot="kvick-chart-legend" {...props} className={cx("kvick-legend", className)}>
      {chart.model.seriesOrder.map((id) => {
        const Icon = icons?.[id];
        return (
          <button key={id} {...itemProps(id)}>
            {Icon
              ? <Icon className="kvick-icon" />
              : <span className="kvick-swatch" style={{ backgroundColor: cssColor(series[id]?.color) }} />}
            <span className="kvick-legend-label">{series[id]?.label ?? id}</span>
          </button>
        );
      })}
    </div>
  );
}

/** What a button with the name of a series needs. A click hides or shows the series. */
export function useLegendItems(interactive = true) {
  const chart = useKvickChartInstance();
  const { emphasizedSeriesId: emphasized, setEmphasizedSeries } = useChartInspection();
  const series = useChartSeries();
  const visibility = useSelector(chart.atoms.seriesVisibility);
  const itemProps = (id: string) => {
    const visible = visibility[id] ?? true;
    const release = () => setEmphasizedSeries(undefined);
    const emphasize = () => setEmphasizedSeries(id);
    return {
      type: "button",
      className: "kvick-legend-item",
      "aria-pressed": visible,
      "data-series": id,
      "data-emphasized": emphasized === id ? "true" : "false",
      "data-dimmed": emphasized && emphasized !== id ? "" : undefined,
      disabled: !interactive,
      onBlur: release,
      onClick: () => void chart.setSeriesVisible(id, !visible, "legend"),
      onFocus: emphasize,
      onPointerEnter: emphasize,
      onPointerLeave: release,
    } as const;
  };
  return { chart, series, itemProps };
}

/** Props for `KvickChartCategoryLegend`. */
export type KvickChartCategoryLegendProps = ComponentProps<"ul"> & {
  readonly categories: readonly AxisCategory[];
  readonly colors: readonly Color[];
};

/** Nobody reads more names than that, and thousands of them would keep the page busy. */
const mostCategories = 40;

/** The colors that the renderer gives to categories. After the last color of a palette, it goes on with the default one. */
export function categoryColors(count: number, palette: readonly Color[]): readonly Color[] {
  return Array.from({ length: Math.min(count, mostCategories) }, (_, index) =>
    palette[index] ?? DEFAULT_SERIES_PALETTE[index % DEFAULT_SERIES_PALETTE.length]!);
}

/**
 * Names and colors of the categories in a pie or another chart that colors its categories. Shows
 * the first 40 and how many more there are.
 */
export function KvickChartCategoryLegend({ categories, colors, className, ...props }: KvickChartCategoryLegendProps) {
  return (
    <ul aria-label="Chart categories" {...props} className={cx("kvick-legend", className)}>
      {categories.slice(0, mostCategories).map((category, index) => {
        const { id, label = id } = typeof category === "string" ? { id: category } : category;
        return (
          <li key={id} className="kvick-legend-item">
            <span
              aria-hidden="true"
              className="kvick-swatch"
              style={{ backgroundColor: cssColor(colors[index % colors.length]) }}
            />
            {label}
          </li>
        );
      })}
      {categories.length > mostCategories && (
        <li className="kvick-legend-item">and {(categories.length - mostCategories).toLocaleString("en-US")} more</li>
      )}
    </ul>
  );
}

/** Props for `KvickChartColorLegend`. */
export type KvickChartColorLegendProps = ComponentProps<"div"> & {
  readonly domain: readonly [number, number];
  readonly colors: readonly Color[];
  readonly label?: string;
};

/** The color scale of a heatmap with its lowest and highest value. */
export function KvickChartColorLegend({ domain, colors, label = "Value", className, ...props }: KvickChartColorLegendProps) {
  return (
    <div aria-label={`${label}: ${domain[0]} to ${domain[1]}`} {...props} className={cx("kvick-color-legend", className)}>
      <span>{label}</span>
      <div
        aria-hidden="true"
        className="kvick-color-scale"
        style={{ background: `linear-gradient(to right in srgb-linear, ${colors.map(cssColor).join(", ")})` }}
      />
      <div className="kvick-between">
        <span>{domain[0]}</span>
        <span>{domain[1]}</span>
      </div>
    </div>
  );
}
