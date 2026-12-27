export * from "./chart.tsx";
export * from "./axis-format.ts";
export * from "./runtime.ts";
export {
  defineSource,
  createEditableDefinition,
  createChartDataView,
  readFieldValue,
  type ChartDataView,
  type SourceFields,
  type SourceValues,
  type SourceValue,
  type SourceObservation,
  type SourceInspection,
  type NormalizedResidentField,
  type NumericFieldKey,
  type XFieldKey,
  type AppendDataInput,
  type AppendDataOptions,
  type AxisCategory,
  type CategoryFieldKey,
  type CategoryColumnInput,
  type ColorScaleInput,
  type HeatmapSeriesDefinitionInput,
  type IntervalSeriesDefinitionInput,
  type PieSeriesDefinitionInput,
  type RadarSeriesDefinitionInput,
  type RadialSeriesDefinitionInput,
  type FinancialSeriesDefinitionInput,
  type BoxPlotSeriesDefinitionInput,
  type ErrorBarSeriesDefinitionInput,
} from "@kvickchart/core";

export { loadWasmStream, type WasmStreamDataset } from "@kvickchart/wasm-renderer";
export { useWasmStream, type UseWasmStreamResult, type WasmStreamOptions, type WasmStreamRequest } from "./use-wasm-stream.ts";

export * from "./reveal.ts";
export * from "./annotations.tsx";

export * from "./css-colors.ts";

export type { ChartTooltipProps } from "./tooltip.tsx";
export { useChartAxisDomain } from "./axis-domain.ts";

export { KvickChart, KvickChartRadarLabels, type KvickChartProps, type KvickChartViewProps } from "./kvick-chart/kvick-chart.tsx";
export {
  KvickChartCategoryLegend,
  KvickChartColorLegend,
  KvickChartLegend,
  type KvickChartCategoryLegendProps,
  type KvickChartColorLegendProps,
  type KvickChartIcons,
  type KvickChartLegendProps,
} from "./kvick-chart/legend.tsx";
export {
  KvickChartTooltip,
  KvickChartTooltipContent,
  type KvickChartTooltipContentProps,
  type KvickChartTooltipProps,
} from "./kvick-chart/tooltip.tsx";
export { KvickChartStatus, type KvickChartStatusProps } from "./kvick-chart/status.tsx";
export { usePageTheme } from "./kvick-chart/page-theme.ts";
