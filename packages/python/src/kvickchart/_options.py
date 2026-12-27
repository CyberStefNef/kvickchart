"""Typed Python builder options. Core JSON definitions retain their camelCase schema."""
from datetime import date, datetime
import sys
from typing import Generic, Literal, Mapping, Sequence, TypeVar
if sys.version_info >= (3, 11):
    from typing import TypedDict
else:
    from typing_extensions import TypedDict
from ._types import Color
from ._references import XAxisId, YAxisId, PaneId

F = TypeVar('F')
X = TypeVar('X')
ColorInput = str | Color | Sequence[float]
InteractionMode = Literal['x', 'y', 'xy']


class StrokeOptions(TypedDict, total=False):
    color: ColorInput
    width: float
    opacity: float
    dash: Literal['solid', 'dot', 'dash', 'long-dash', 'dash-dot', 'long-dash-dot']
    join: Literal['miter', 'round', 'bevel']


class FillOptions(TypedDict, total=False):
    color: ColorInput
    opacity: float
    gradient: tuple[float, float]


class MarkerOptions(TypedDict, total=False):
    shape: Literal['circle', 'square', 'diamond']
    radius: float
    fill: FillOptions
    stroke: StrokeOptions


class _Transform(TypedDict):
    type: str


class FilterTransform(TypedDict):
    type: Literal['filter']
    field: Literal['x', 'y']
    operator: Literal['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'between']
    value: float


class BetweenFilterTransform(FilterTransform):
    max: float


class _CalculateRequired(TypedDict):
    type: Literal['calculate']
    field: Literal['x', 'y']
    operation: Literal['add', 'subtract', 'multiply', 'divide', 'pow', 'log', 'abs']


class CalculateTransform(_CalculateRequired, total=False):
    value: float


class _BinRequired(TypedDict):
    type: Literal['bin']
    field: Literal['x', 'y']


class BinTransform(_BinRequired, total=False):
    step: float
    max_bins: int


class AggregateTransform(TypedDict):
    type: Literal['aggregate']
    group_by: Literal['x', 'y']
    operation: Literal['count', 'sum', 'mean', 'min', 'max']


class WindowTransform(TypedDict):
    type: Literal['window']
    field: Literal['x', 'y']
    operation: Literal['mean', 'sum', 'min', 'max']
    size: int


class _HistogramRequired(TypedDict):
    type: Literal['histogram']
    field: Literal['x', 'y']


class HistogramTransform(_HistogramRequired, total=False):
    bins: int


Transform = FilterTransform | BetweenFilterTransform | CalculateTransform | BinTransform | AggregateTransform | WindowTransform | HistogramTransform


class SeriesOptions(TypedDict, total=False):
    label: str
    color: ColorInput
    opacity: float
    transforms: Sequence[Transform]


class LineOptions(SeriesOptions, total=False):
    stroke: StrokeOptions
    markers: Literal[False] | MarkerOptions
    curve: Literal['linear', 'smooth', 'step-after', 'step-before']


class PointStyleOptions(TypedDict, total=False):
    color: ColorInput
    radius: float
    opacity: float


class ScatterOptions(SeriesOptions, total=False):
    marker: MarkerOptions
    point_styles: Sequence[PointStyleOptions]


class BarOptions(SeriesOptions, total=False):
    band_width: float
    orientation: Literal['vertical', 'horizontal']
    stack: str
    stack_mode: Literal['sum', 'percent']
    bar_gap: float
    corner_radius: float
    fill: FillOptions
    stroke: StrokeOptions
    width: float
    baseline: float


class AreaOptions(SeriesOptions, Generic[F], total=False):
    fill: FillOptions
    stroke: StrokeOptions
    baseline: float
    baseline_field: F
    stack: str
    stack_gaps: Literal['zero', 'gap']
    curve: Literal['linear', 'smooth', 'step-after', 'step-before']


class _IntervalRequired(TypedDict, Generic[X]):
    x2: X


class IntervalOptions(_IntervalRequired[X], SeriesOptions, Generic[X, F], total=False):
    min_width: float
    cell_height: float
    corner_radius: float
    color_field: F
    colors: Sequence[ColorInput]
    fill: FillOptions
    stroke: StrokeOptions


class ColorScaleOptions(TypedDict, total=False):
    domain: tuple[float, float]
    colors: Sequence[ColorInput]


class _HeatmapRequired(TypedDict, Generic[F]):
    value: F


class HeatmapOptions(_HeatmapRequired[F], SeriesOptions, Generic[F], total=False):
    cell_width: float
    cell_height: float
    color_scale: ColorScaleOptions


class PieOptions(SeriesOptions, total=False):
    inner_radius: float
    pad_angle: float
    corner_radius: float
    colors: Sequence[ColorInput]


class RadarOptions(SeriesOptions, total=False):
    fill: FillOptions
    stroke: StrokeOptions
    start_angle: float
    outer_radius: float
    grid_shape: Literal['polygon', 'circle', 'none']
    grid_levels: int
    marker_radius: float


class RadialOptions(SeriesOptions, total=False):
    start_angle: float
    end_angle: float
    inner_radius: float
    outer_radius: float
    bar_gap: float
    corner_radius: float
    colors: Sequence[ColorInput]
    track_color: ColorInput


class _PolarSectorRequired(TypedDict):
    start_angle: float
    end_angle: float
    outer_radius: float


class PolarSectorOptions(_PolarSectorRequired, total=False):
    inner_radius: float
    fill: FillOptions
    stroke: StrokeOptions


class PolarBarOptions(SeriesOptions, total=False):
    angle_unit: Literal['degrees', 'radians']
    zero_angle: float
    clockwise: bool
    angular_width: float
    baseline: float
    outer_radius: float
    grid_levels: int
    angular_ticks: Sequence[float]
    color_scale: ColorScaleOptions
    fill: FillOptions
    stroke: StrokeOptions
    sectors: Sequence[PolarSectorOptions]


class _FinancialRequired(TypedDict, Generic[F]):
    open: F
    high: F
    low: F


class FinancialOptions(_FinancialRequired[F], SeriesOptions, Generic[F], total=False):
    width: float
    rising_color: ColorInput
    falling_color: ColorInput


class _BoxRequired(TypedDict, Generic[F]):
    low: F
    q1: F
    q3: F
    high: F


class BoxPlotOptions(_BoxRequired[F], SeriesOptions, Generic[F], total=False):
    width: float


class _ErrorRequired(TypedDict, Generic[F]):
    low: F
    high: F


class ErrorBarOptions(_ErrorRequired[F], SeriesOptions, Generic[F], total=False):
    width: float


class ScaleOptions(TypedDict, total=False):
    type: Literal['linear', 'log', 'symlog', 'time']
    clamp: bool
    reverse: bool
    base: float
    constant: float


class AxisFormatOptions(TypedDict, total=False):
    locale: str | Sequence[str]
    time_zone: str
    notation: Literal['standard', 'si', 'percent']
    si_prefix: Literal['auto', 'y', 'z', 'a', 'f', 'p', 'n', 'µ', 'm', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y']
    maximum_fraction_digits: int


class AxisOptions(TypedDict, total=False):
    type: Literal['number', 'time', 'category']
    categories: Sequence[str | Mapping[str, str]]
    label: str
    unit: str
    side: Literal['top', 'bottom', 'left', 'right']
    constrain_to_data: bool
    reset_domain: Sequence[float | datetime | date]
    tick_count: int
    empty_visibility: Literal['show', 'hide']
    scale: ScaleOptions
    format: AxisFormatOptions
    zero_line: Literal[False] | StrokeOptions


class GridOptions(StrokeOptions, total=False):
    horizontal: bool
    vertical: bool


class ThemeLineOptions(LineOptions, total=False):
    outline: float


class ThemeBarOptions(BarOptions, total=False):
    stack_gap: float


class ThemeHeatmapOptions(TypedDict, total=False):
    colors: Sequence[ColorInput]
    gap: float


class ThemeCandlestickOptions(TypedDict, total=False):
    rising_color: ColorInput
    falling_color: ColorInput


class ThemeMarksOptions(TypedDict, total=False):
    line: ThemeLineOptions
    scatter: ScatterOptions
    bar: ThemeBarOptions
    area: AreaOptions[str]
    heatmap: ThemeHeatmapOptions
    candlestick: ThemeCandlestickOptions


class AxisLineOptions(StrokeOptions, total=False):
    hover_color: ColorInput
    active_color: ColorInput
    tick_length: float
    inset: float
    horizontal: bool
    vertical: bool


class ThemeOptions(TypedDict, total=False):
    background: ColorInput
    palette: Sequence[ColorInput]
    grid: GridOptions
    axis_line: AxisLineOptions
    marks: ThemeMarksOptions


class MarginOptions(TypedDict, total=False):
    left: float
    right: float
    top: float
    bottom: float


class LayoutOptions(TypedDict, total=False):
    font_size: float
    direction: Literal['vertical', 'horizontal']
    gap: float
    pane_weights: Mapping[str, float]
    legend: bool
    margin: MarginOptions


class InteractionOptions(TypedDict, total=False):
    wheel_zoom: bool | Literal['focused']
    wheel_zoom_mode: InteractionMode
    drag_pan: bool
    drag_pan_mode: InteractionMode
    hover_mode: Literal['auto', 'nearest', 'x', 'x-interpolate']
    tooltip: bool


class AxisDataDomain(TypedDict):
    source: Literal['data']


class AxisFixedDomain(TypedDict):
    source: Literal['fixed']
    domain: tuple[float, float]


class SelectionInterval(TypedDict):
    id: str
    axisId: str
    domain: tuple[float, float]
    kind: Literal['interval']


class SelectionIntervalOptions(TypedDict):
    id: str
    axis_id: str
    domain: tuple[float, float]
    kind: Literal['interval']


class SelectionState(TypedDict):
    series: Sequence[str]
    intervals: Sequence[SelectionInterval | SelectionIntervalOptions]


class InitialState(TypedDict, total=False):
    axis_domains: Mapping[str, AxisDataDomain | AxisFixedDomain]
    series_visibility: Mapping[str, bool]
    axisDomains: Mapping[str, AxisDataDomain | AxisFixedDomain]
    seriesVisibility: Mapping[str, bool]
    selection: SelectionState


class ChartOptions(TypedDict, total=False):
    theme: ThemeOptions
    title: str
    height: int
    layout: LayoutOptions
    initial_state: InitialState
    interaction: InteractionOptions

from ._types import AxisDefinitionInput, PaneDefinitionInput, SeriesDefinitionInput

class ChartCreationOptions(ChartOptions, total=False):
    column_names: Sequence[str]
