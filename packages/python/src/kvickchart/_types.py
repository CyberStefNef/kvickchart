"""Typed forms of the public, serializable KvickChart core definition."""
from typing import Literal, Mapping, Sequence, TypedDict

SeriesType = Literal['line', 'scatter', 'bar', 'area', 'interval', 'heatmap', 'pie', 'radar', 'radial', 'polar-bar', 'candlestick', 'ohlc', 'boxplot', 'errorbar']
Color = tuple[float, float, float, float]


class _AxisRequired(TypedDict):
    id: str
    dimension: Literal['x', 'y']


class AxisDefinitionInput(_AxisRequired, total=False):
    type: Literal['number', 'time', 'category']
    categories: Sequence[str | Mapping[str, str]]
    label: str
    unit: str
    side: Literal['left', 'right', 'top', 'bottom']
    constrainToData: bool
    resetDomain: Sequence[float]
    tickCount: int
    emptyVisibility: Literal['show', 'hide']
    scale: Mapping[str, object]
    format: Mapping[str, object]
    zeroLine: bool | Mapping[str, object]


class PaneDefinitionInput(TypedDict):
    id: str
    xAxes: Sequence[str]
    yAxes: Sequence[str]


class _SeriesRequired(TypedDict):
    id: str
    type: SeriesType
    x: str
    y: str
    xAxis: str
    yAxis: str
    pane: str


class SeriesDefinitionInput(_SeriesRequired, total=False):
    label: str
    color: Color
    opacity: float
    transforms: Sequence[Mapping[str, object]]
    stroke: Mapping[str, object]
    fill: Mapping[str, object]
    marker: Mapping[str, object]
    markers: Literal[False] | Mapping[str, object]
    curve: Literal['linear', 'smooth', 'step-after', 'step-before']
    orientation: Literal['vertical', 'horizontal']
    stack: str
    stackMode: Literal['sum', 'percent']
    stackGaps: Literal['zero', 'gap']
    width: float
    baseline: float
    baselineField: str
    barGap: float
    cornerRadius: float
    x2: str
    minWidth: float
    cellWidth: float
    cellHeight: float
    colorField: str
    colors: Sequence[Color]
    value: str
    colorScale: Mapping[str, object]
    innerRadius: float
    outerRadius: float
    padAngle: float
    startAngle: float
    endAngle: float
    gridShape: Literal['polygon', 'circle', 'none']
    gridLevels: int
    markerRadius: float
    angleUnit: Literal['degrees', 'radians']
    zeroAngle: float
    clockwise: bool
    angularWidth: float
    angularTicks: Sequence[float]
    sectors: Sequence[Mapping[str, object]]
    trackColor: Color
    open: str
    high: str
    low: str
    risingColor: Color
    fallingColor: Color
    q1: str
    q3: str


class _DefinitionRequired(TypedDict):
    axes: Sequence[AxisDefinitionInput]
    panes: Sequence[PaneDefinitionInput]
    series: Sequence[SeriesDefinitionInput]


class ChartDefinitionInput(_DefinitionRequired, total=False):
    theme: Mapping[str, object]
