"""Reject misspelled options at the builder call instead of ignoring them.

The accepted names come from the public option types in ``_options``. Complete
core definitions passed as dictionaries are not checked here.
"""
from collections.abc import Mapping
from difflib import get_close_matches
import math
from typing import Literal, get_args, get_origin, get_type_hints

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


# Every option name below has one meaning wherever it occurs in a definition.
_CHOICES = {_camel(name): get_args(hint)
            for options in (o.StrokeOptions, o.MarkerOptions, o.LineOptions, o.BarOptions, o.AreaOptions,
                            o.RadarOptions, o.PolarBarOptions, o.AxisFormatOptions)
            for name, hint in get_type_hints(options).items() if get_origin(hint) is Literal}
_POSITIVE = {'width', 'radius', 'cellWidth', 'cellHeight', 'angularWidth', 'bandWidth'}
_NONNEGATIVE = {'cornerRadius', 'barGap', 'minWidth', 'markerRadius', 'tickLength', 'inset',
                'outline', 'stackGap', 'gap'}
_COLORS = {'color', 'background', 'risingColor', 'fallingColor', 'trackColor', 'hoverColor', 'activeColor'}


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _unit(value):
    return _number(value) and 0 <= value <= 1


def _color(value):
    return isinstance(value, list) and len(value) == 4 and all(map(_unit, value))


def _domain(value):
    return isinstance(value, list) and len(value) == 2 and all(map(_number, value)) and value[0] < value[1]


def _values(values, subject):
    for name, value in values.items():
        path = f'{subject} {name}'
        if name in _CHOICES:
            if value not in _CHOICES[name]:
                raise ValueError(f'{path} cannot be {value!r}{suggest(value, _CHOICES[name])}')
        elif name == 'opacity' and not _unit(value):
            raise ValueError(f'{path} must be between 0 and 1')
        elif name in _POSITIVE and not (_number(value) and value > 0):
            raise ValueError(f'{path} must be finite and positive')
        elif name in _NONNEGATIVE and not (_number(value) and value >= 0):
            raise ValueError(f'{path} must be finite and nonnegative')
        elif name in _COLORS and value is not None and not _color(value):
            raise ValueError(f'{path} must contain four components from 0 to 1')
        elif name in ('colors', 'palette') and not all(map(_color, value or ())):
            raise ValueError(f'{path} must each contain four components from 0 to 1')
        elif name == 'gradient' and not (isinstance(value, list) and len(value) == 2 and all(map(_unit, value))):
            raise ValueError(f'{path} needs two opacity multipliers from 0 to 1')
        elif isinstance(value, Mapping):
            _values(value, path)
        elif name in ('sectors', 'pointStyles', 'pointStylePalette'):
            for item in value or ():
                _values(item, path)


def definition(value):
    """Reject values the chart core rejects, so every output format fails alike."""
    for axis in value['axes']:
        subject, kind = f"axis {axis['id']}", axis.get('type') or 'number'
        format = axis.get('format') or {}
        _values(format, f'{subject} format')
        wrong = [name for name in (('timeZone',) if kind != 'time' else ('notation', 'siPrefix', 'maximumFractionDigits')) if name in format]
        if kind == 'category':
            wrong += [name for name in ('notation', 'siPrefix', 'maximumFractionDigits') if name in format]
        if wrong:
            raise ValueError(f'{subject} format.{wrong[0]} does not apply to a {kind} axis')
        if axis.get('zeroLine'):
            _values(axis['zeroLine'], f'{subject} zeroLine')
        if 'resetDomain' in axis and not _domain(axis['resetDomain']):
            raise ValueError(f'{subject} resetDomain must be finite and increasing')
    for series in value['series']:
        subject = f"series {series['id']}"
        _values(series, subject)
        stacked = series.get('stack') is not None
        if series.get('stackMode') is not None and not stacked:
            raise ValueError(f'{subject} stackMode requires stack')
        if series['type'] == 'area' and [stacked, 'baseline' in series, 'baselineField' in series].count(True) > 1:
            raise ValueError(f'{subject} can use only one of stack, baseline and baselineField')
    _values(value.get('theme') or {}, 'theme')


def layout(value):
    if 'gap' in value and not (_number(value['gap']) and 0 <= value['gap'] <= 200):
        raise ValueError('layout gap must be between 0 and 200')
    for side, margin in (value.get('margin') or {}).items():
        if not (_number(margin) and 0 <= margin <= 500):
            raise ValueError(f'layout margin {side} must be between 0 and 500')
    for pane, weight in (value.get('paneWeights') or {}).items():
        if not (_number(weight) and weight > 0):
            raise ValueError(f'layout pane_weights {pane!r} must be finite and positive')


def initial_state(values):
    """Accept snake_case or core names; axis and series IDs stay as they are."""
    if values is None:
        return {}
    if not isinstance(values, Mapping):
        raise TypeError('initial_state must be a mapping')
    _check(values, _names(o.InitialState), 'initial_state')
    result = {_camel(name): value for name, value in values.items() if value is not None}
    for name, value in result.items():
        if not isinstance(value, Mapping):
            raise TypeError(f'initial_state {name} must be a mapping')
    for axis, domain in result.get('axisDomains', {}).items():
        if not isinstance(domain, Mapping) or domain.get('source') not in ('data', 'fixed'):
            raise ValueError(f"initial_state axis domain {axis!r} needs source 'data' or 'fixed'")
        _check(domain, ('source', 'domain'), 'axis domain')
    if 'selection' in result:
        selection = result['selection'] = dict(result['selection'])
        _check(selection, _names(o.SelectionState), 'selection')
        selection['intervals'] = [{_camel(key): item for key, item in interval.items()} for interval in selection.get('intervals', ())]
    return result


def state(values, axes, series):
    """Check an initial state against the chart it opens."""
    def known(ids, choices, kind):
        for key in ids:
            if key not in choices:
                raise ValueError(f'initial_state names a missing {kind} {key!r}{suggest(key, choices)}')
    domains, selection = values.get('axisDomains', {}), values.get('selection', {})
    intervals = selection.get('intervals', [])
    known([*domains, *(interval.get('axisId') for interval in intervals)], axes, 'axis')
    known([*values.get('seriesVisibility', {}), *selection.get('series', [])], series, 'series')
    for axis, domain in [(axis, value.get('domain')) for axis, value in domains.items() if value['source'] == 'fixed'] + [
            (interval['axisId'], interval.get('domain')) for interval in intervals]:
        if not _domain(domain):
            raise ValueError(f'initial_state domain of axis {axis!r} must be two finite increasing values')
        if (axes[axis].get('scale') or {}).get('type') == 'log' and domain[0] <= 0:
            raise ValueError(f'initial_state domain of log axis {axis!r} must be positive')
