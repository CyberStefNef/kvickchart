"""Reject misspelled options at the builder call instead of ignoring them.

The accepted names come from the public option types in ``_options``. Complete
core definitions passed as dictionaries are not checked here.
"""
from collections.abc import Mapping
from difflib import get_close_matches

from . import _options as o

_SERIES = {
    'line': o.LineOptions, 'scatter': o.ScatterOptions, 'bar': o.BarOptions,
    'area': o.AreaOptions, 'interval': o.IntervalOptions, 'heatmap': o.HeatmapOptions,
    'pie': o.PieOptions, 'radar': o.RadarOptions, 'radial': o.RadialOptions,
    'polar-bar': o.PolarBarOptions, 'candlestick': o.FinancialOptions,
    'ohlc': o.FinancialOptions, 'boxplot': o.BoxPlotOptions, 'errorbar': o.ErrorBarOptions,
}
# Accepted by a renderer without being part of the public option types.
_EXTRA = {
    'scatter': ('point_style_field', 'point_style_palette'),
    'bar': ('color_field', 'colors'),
    'heatmap': ('color_field', 'colors'),
    'axis': ('tick_values', 'tick_labels'),
    'layout': ('class_name', 'legend_order', 'legend_position'),
}
_NESTED = {
    'stroke': o.StrokeOptions, 'fill': o.FillOptions, 'marker': o.MarkerOptions,
    'markers': o.MarkerOptions, 'color_scale': o.ColorScaleOptions,
    'scale': o.ScaleOptions, 'format': o.AxisFormatOptions, 'zero_line': o.StrokeOptions,
    'grid': o.GridOptions, 'axis_line': o.AxisLineOptions, 'margin': o.MarginOptions,
}


def _camel(name):
    first, *rest = name.split('_')
    return first + ''.join(part[:1].upper() + part[1:] for part in rest)


def _names(options):
    return options.__required_keys__ | options.__optional_keys__


def suggest(value, choices):
    match = get_close_matches(str(value), sorted(choices), n=1)
    return f'; did you mean {match[0]!r}?' if match else f'. Choose from: {", ".join(sorted(choices))}'


def _check(values, accepted, subject, prefix=''):
    known = {_camel(name): name for name in accepted}
    for key, value in values.items():
        name = known.get(_camel(key)) if isinstance(key, str) else None
        if name is None:
            raise TypeError(f'Unknown {subject} option {prefix + str(key)!r}{suggest(key, accepted)}')
        if name in _NESTED and isinstance(value, Mapping):
            _check(value, _names(_NESTED[name]), subject, f'{prefix}{name}.')


def series_type(kind):
    if not isinstance(kind, str) or kind not in _SERIES:
        raise ValueError(f'Unsupported series type: {kind!r}{suggest(kind, _SERIES)}')


def series_options(kind, values):
    series_type(kind)
    _check(values, {*_names(_SERIES[kind]), *_EXTRA.get(kind, ())}, f'{kind} series')


def section_options(section, values):
    if isinstance(values, Mapping):
        options = {'axis': o.AxisOptions, 'layout': o.LayoutOptions,
                   'interaction': o.InteractionOptions, 'theme': o.ThemeOptions}[section]
        _check(values, {*_names(options), *_EXTRA.get(section, ())}, section)
