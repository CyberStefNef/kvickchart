"""Portable column snapshots; chart semantics remain owned by @kvickchart/core."""
from array import array
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, date, time, timezone, timedelta
from ._adapters import adapt_column, frame_columns, is_iana_zone, value_zones
from itertools import islice
from numbers import Integral, Real
from decimal import Decimal
import json
import math
import sys
import warnings
from typing import Any
from . import _validate

MAX_VALUES = 20_000_000
MAX_BYTES = 160_000_000
SERIES_TYPES = frozenset(('line', 'scatter', 'bar', 'area', 'interval', 'heatmap', 'pie', 'radar', 'radial', 'polar-bar', 'candlestick', 'ohlc', 'boxplot', 'errorbar'))
EXTRA_FIELDS = {'interval': ('x2', 'colorField'), 'heatmap': ('value', 'colorField'), 'bar': ('colorField',), 'candlestick': ('open', 'high', 'low'), 'ohlc': ('open', 'high', 'low'), 'boxplot': ('low', 'q1', 'q3', 'high'), 'errorbar': ('low', 'high')}


def epoch_ms(value):
    if isinstance(value, datetime):
        if value.tzinfo is None or value.utcoffset() is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.timestamp() * 1000
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc).timestamp() * 1000
    if isinstance(value, timedelta):
        return value.total_seconds() * 1000
    if isinstance(value, time):
        raise TypeError('datetime.time values have no date; combine them with a date, or use a timedelta')
    if type(value).__module__.split('.')[0] == 'numpy' and getattr(getattr(value, 'dtype', None), 'kind', None) in ('M', 'm'):
        return float(adapt_column(value).values[0])
    return float(value)


@dataclass(frozen=True)
class RangeField:
    start: float
    step: float
    length: int
    temporal: bool = False
    zones: frozenset[str] = frozenset()


def integer(value):
    """A whole number as int, including NumPy integers; None for anything else."""
    return int(value) if isinstance(value, Integral) and not isinstance(value, bool) else None


def range_field(*, start=0, step=1, length):
    length = integer(length)
    if length is None or not 0 <= length <= MAX_VALUES:
        raise ValueError('Range length must be an integer between 0 and 20,000,000')
    temporal = isinstance(start, (datetime, date))
    zones = frozenset(value_zones([start]) if temporal else ())
    start, step = epoch_ms(start), epoch_ms(step)
    if not math.isfinite(start) or not math.isfinite(step):
        raise ValueError('Range start and step must be finite')
    if length and not math.isfinite(start + step * (length - 1)):
        raise ValueError('Range endpoint must be finite')
    return RangeField(start, step, length, temporal, zones)


def color(value):
    """Convert a CSS hex/named/rgb color or validate four linear RGBA channels."""
    from ._colors import parse_color
    return tuple(parse_color(value))


def options(value):
    """Python builders accept snake_case; raw definitions use the core schema."""
    if isinstance(value, Mapping):
        result = {}
        for key, item in value.items():
            if not isinstance(key, str):
                raise TypeError('Option keys must be strings')
            parts = key.split('_')
            key = parts[0] + ''.join(p[:1].upper() + p[1:] for p in parts[1:])
            if item is None:
                # Core treats a missing option as its default, but rejects null.
                continue
            if key == 'paneWeights':
                item = dict(item)
            elif key in ('color', 'background', 'risingColor', 'fallingColor', 'trackColor', 'hoverColor', 'activeColor'):
                item = color(item)
            elif key in ('colors', 'palette'):
                item = [color(c) for c in item]
            else:
                item = options(item)
            result[key] = item
        return result
    if isinstance(value, (list, tuple)):
        return [options(v) for v in value]
    if isinstance(value, (datetime, date, timedelta)):
        return epoch_ms(value)
    if isinstance(value, bool):
        return value
    if isinstance(value, Integral):
        return int(value)
    if isinstance(value, (Real, Decimal)):
        return float(value)
    return value


def _missing(value):
    if value is None:
        return True
    if isinstance(value, Real):
        return math.isnan(float(value))
    if isinstance(value, Decimal):
        return value.is_nan()
    module = type(value).__module__.split('.')[0]
    if module == 'pandas' and type(value).__name__ in ('NAType', 'NaTType'):
        return True
    return module == 'numpy' and getattr(getattr(value, 'dtype', None), 'kind', None) in ('M', 'm') and str(value) == 'NaT'


def _temporal(value):
    return isinstance(value, (datetime, date)) or (type(value).__module__.split('.')[0] == 'numpy' and getattr(getattr(value, 'dtype', None), 'kind', None) == 'M')


class Column:
    def __init__(self, values):
        self.temporal = False
        self.zones = set()
        self.categories = None
        if isinstance(values, RangeField):
            self.temporal, self.zones = values.temporal, values.zones
            self.kind, self.values, self.length = 'range', values, values.length
            return
        adapted = adapt_column(values)
        values, self.temporal, self.categories = adapted.values, adapted.temporal, adapted.categories
        try:
            view = memoryview(values)
        except (TypeError, ValueError):
            view = None
        if view is not None:
            if view.ndim != 1:
                raise TypeError('Expected one-dimensional columns')
            if view.c_contiguous and view.format == 'd':
                if len(view) > MAX_VALUES:
                    raise ValueError('A column exceeds 20,000,000 values')
                self.kind, self.values, self.length = 'numeric', view, len(view)
                if self.temporal:
                    self.zones = adapted.zones or {'UTC'}
                return
        # Object/string/numeric arrays and ordinary iterables share this path.
        items = list(islice(values, MAX_VALUES + 1))
        if len(items) > MAX_VALUES:
            raise ValueError("A column exceeds 20,000,000 values")
        items = [None if _missing(item) else item for item in items]
        present = [item for item in items if item is not None]
        if adapted.text or (present and all(isinstance(item, str) for item in present)):
            self.kind, self.values = 'text', items
        else:
            self.temporal = self.temporal or any(_temporal(item) for item in present)
            if self.temporal and not all(_temporal(item) for item in present) and not adapted.temporal:
                raise TypeError('A temporal column must contain datetimes or None')
            if self.temporal:
                self.zones = value_zones(present)
            self.kind = 'numeric'
            self.values = memoryview(array('d', (math.nan if item is None else epoch_ms(item) for item in items)))
        self.length = len(items)

    def declare(self, kind):
        """Give a column without any values the kind that its schema declares."""
        if kind not in ('time', 'text') or self.kind != 'numeric' or self.zones or not all(map(math.isnan, self.values)):
            return
        if kind == 'time':
            self.temporal = True
        else:
            self.kind, self.values, self.categories = 'text', [None] * self.length, None

    def has(self, test):
        """Whether any number passes 'isinf' or 'isnan'."""
        if self.kind != 'numeric' or not self.length:
            return False
        numpy = sys.modules.get('numpy')
        if numpy is not None:
            return bool(getattr(numpy, test)(numpy.frombuffer(self.values)).any())
        return any(map(getattr(math, test), self.values))

    def descriptor(self, name, offset):
        if self.kind == 'range':
            return {'name': name, 'kind': 'range', 'start': self.values.start, 'step': self.values.step, 'length': self.length}, b''
        if self.kind == 'text':
            blob = json.dumps(self.values, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode()
        else:
            view = self.values
            if sys.byteorder != 'little':
                copied = array('d', view)
                copied.byteswap()
                view = memoryview(copied)
            blob = view.cast('B').tobytes()
        return {'name': name, 'kind': self.kind, 'length': self.length, 'offset': offset, 'byteLength': len(blob)}, blob


class ColumnStore(Mapping):
    """Only materialize columns actually bound by a chart's series."""
    def __init__(self, raw):
        self.raw = dict(raw)
        self.cache = {}

    def __len__(self):
        return len(self.raw)

    def __iter__(self):
        return iter(self.raw)

    def __contains__(self, name):
        return name in self.raw

    def __getitem__(self, name):
        if name not in self.cache:
            if not name or name in ('__proto__', 'constructor', 'prototype'):
                raise ValueError(f'A chart cannot use a column named {name!r}; rename it')
            self.cache[name] = self.raw[name] if isinstance(self.raw[name], Column) else Column(self.raw[name])
        return self.cache[name]


def columns(data, column_names=None):
    data = frame_columns(data, column_names)
    if data is None or not data:
        raise TypeError('data must be a mapping, supported dataframe/table, structured array or 2D matrix')
    # Series refer to columns by text. Other columns may have any name.
    named = {name: data[name] for name in data if isinstance(name, str)}
    if not named:
        raise ValueError('Column names must be strings')
    return ColumnStore(named)


def _json_default(value):
    if isinstance(value, (datetime, date, timedelta)):
        return epoch_ms(value)
    if isinstance(value, Integral):
        return int(value)
    if isinstance(value, (Real, Decimal)):
        return float(value)
    if type(value).__module__.split('.')[0] == 'numpy':
        if getattr(value.dtype, 'kind', None) in ('M', 'm') and getattr(value, 'ndim', 1) == 0:
            return float(adapt_column(value).values[0])
        return value.tolist()
    raise TypeError(f'{type(value).__name__} is not a serializable chart option')


def json_copy(value):
    # Also rejects callbacks, custom objects and nonfinite definition options.
    return json.loads(json.dumps(value, allow_nan=False, default=_json_default))


def _use_column_time_zones(definition, columns):
    """Show aware times in their own zone, unless the axis format names one."""
    for axis in definition['axes']:
        if axis.get('type') != 'time' or (axis.get('format') or {}).get('timeZone') is not None:
            continue
        zones = set()
        for series in definition['series']:
            if series.get(axis['dimension'] + 'Axis') == axis['id']:
                for field in (series[axis['dimension']], series.get('x2') if axis['dimension'] == 'x' else None):
                    if field in columns:
                        zones |= columns[field].zones
        zone = next(iter(zones)) if len(zones) == 1 else None
        if zone is not None and is_iana_zone(zone):
            if zone != 'UTC':
                axis['format'] = {**(axis.get('format') or {}), 'timeZone': zone}
        elif zones:
            warnings.warn(f"Axis {axis['id']!r} shows UTC: its times use {', '.join(sorted(zones))}. "
                          "Convert them to one IANA zone, or set the axis option format={'time_zone': ...}.", stacklevel=2)


def check_positions(chart):
    """The interactive viewer needs every position; images leave out the rows without one."""
    for field in dict.fromkeys(series['x'] for series in chart._definition['series']):
        if chart._columns[field].has('isnan'):
            raise ValueError(f'Column {field!r} has missing x values, which interactive charts cannot show; remove those rows')


def snapshot(chart):
    definition = json_copy(chart.definition)
    for section in ('axes', 'panes', 'series'):
        items = definition.get(section)
        if not isinstance(items, list) or not items:
            raise ValueError(f'Chart definition needs a nonempty {section} list')
        if len(items) > {'axes': 64, 'panes': 16, 'series': 256}[section] or any(not isinstance(item, dict) for item in items):
            raise ValueError(f'Invalid or excessive {section} definitions')
        ids = [item.get('id') for item in items]
        if any(not isinstance(key, str) or not key for key in ids) or len(set(ids)) != len(ids):
            raise ValueError(f'Chart {section} must have unique nonempty IDs')
    axes = {a['id']: a for a in definition['axes']}
    panes = {p['id']: p for p in definition['panes']}
    if len(panes) > 16:
        raise ValueError('At most 16 panes are supported by this viewer')
    for pane in panes.values():
        for dimension in ('x', 'y'):
            keys = pane.get(dimension + 'Axes')
            if not isinstance(keys, list) or not keys:
                raise ValueError(f'Pane {pane["id"]} needs {dimension}Axes')
            for key in keys:
                if key not in axes or axes[key].get('dimension') != dimension:
                    raise ValueError(f'Invalid {dimension} axis {key!r} in pane {pane["id"]}')
    needed = set()
    for series in definition['series']:
        kind = series.get('type')
        if kind not in SERIES_TYPES:
            raise ValueError(f'Unsupported series type: {kind!r}')
        pane = panes.get(series.get('pane'))
        if pane is None:
            raise ValueError(f'Missing pane for series {series["id"]}')
        fields = [series.get('x'), series.get('y')]
        required = EXTRA_FIELDS.get(kind, ())
        for key in required:
            if key == 'colorField' and key not in series:
                continue
            fields.append(series.get(key))
        for channel in ('baselineField', 'pointStyleField'):
            if series.get(channel) is not None:
                fields.append(series[channel])
        for field in fields:
            if field not in chart._columns:
                raise ValueError(f'Series {series["id"]} references missing field {field!r}')
        for field in fields:
            chart._source.check(field, chart._binding_types.get(field))
            if field not in needed and chart._columns[field].has('isinf'):
                raise ValueError(f'Column {field!r} contains infinite values; use None or NaN for missing values')
        needed.update(fields)
        if len({chart._columns[field].length for field in fields}) != 1:
            raise ValueError(f'Series {series["id"]} fields must have equal lengths')
        for dimension in ('x', 'y'):
            axis_id = series.get(dimension + 'Axis')
            if axis_id not in pane[dimension + 'Axes']:
                raise ValueError(f'Series {series["id"]} axis {axis_id!r} is not in its pane')
    layout, initial_state = json_copy(chart.layout), json_copy(chart.initial_state)
    _validate.definition(definition)
    _validate.layout(layout)
    _validate.state(initial_state, axes, {series['id'] for series in definition['series']})
    _use_column_time_zones(definition, chart._columns)
    if len(needed) > 256:
        raise ValueError('At most 256 bound columns are supported')
    descriptors, blobs, offset = [], [], 0
    count = 0
    for name in chart._columns:
        if name not in needed:
            continue
        column = chart._columns[name]
        count += column.length if column.kind != 'range' else 0
        if count > MAX_VALUES:
            raise ValueError('Chart exceeds 20,000,000 stored source values')
        descriptor, blob = column.descriptor(name, offset)
        descriptors.append(descriptor)
        blobs.append(blob)
        offset += len(blob)
        if offset > MAX_BYTES:
            raise ValueError('Chart source data exceeds 160 MB')
    metadata = {'version': 2, 'definition': definition, 'columns': descriptors, 'title': chart.title,
                'height': chart.height, 'layout': layout,
                'initialState': initial_state, 'interaction': json_copy(chart.interaction)}
    if len(json.dumps(metadata, allow_nan=False).encode()) > 1_048_448:
        axis = max(definition['axes'], key=lambda axis: len(axis.get('categories') or ()))
        count = len(axis.get('categories') or ())
        raise ValueError('Chart definition metadata exceeds 1 MiB' + (
            f": axis {axis['id']!r} has {count:,} distinct text labels. Convert them to numbers or dates, or plot fewer" if count > 1000 else ''))
    return metadata, b''.join(blobs)
