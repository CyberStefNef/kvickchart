"""Pure definition edits matching packages/core/src/definition.ts.

Helpers leave structural validation to the chart boundary, as the web helpers do.
Typed IDs and column references are Python's adaptation of literal-type checks.
"""
from . import _spec, _validate
from ._fields import Column
from ._references import XAxisId, YAxisId, PaneId, SeriesId

FIELD_CHANNELS = ('x2', 'color_field', 'colorField', 'value', 'baseline_field', 'baselineField', 'open', 'high', 'low', 'q1', 'q3')


class _Definition(dict):
    def __init__(self, value, refs=None, owner=None, auto_axes=()):
        super().__init__(value)
        self._refs = dict(refs or {})
        self._owner = owner
        self._auto_axes = set(auto_axes)


def _copy(definition):
    return _Definition(_spec.json_copy(definition), getattr(definition, '_refs', {}), getattr(definition, '_owner', None), getattr(definition, '_auto_axes', ()))


def _id(value, cls):
    if not isinstance(value, cls):
        raise TypeError(f'Use a typed {cls.__name__} reference')
    return str(value)


def _axis_id(value, dimension):
    return _id(value, XAxisId if dimension == 'x' else YAxisId)


def _field(definition, series_id, channel, field):
    if not isinstance(field, Column) or field._owner is None:
        raise TypeError('Use a bound column reference from source.columns')
    definition._refs[series_id, channel] = field
    return field.name


def define_chart(*, axes=(), panes=(), series=(), theme=None):
    """Define the same axes/panes/series/theme model as defineChart on the web.

    Core dictionary inputs retain their camelCase keys. Typed edits use snake_case
    keywords and preserve column ownership until the chart consumes the definition.
    """
    value = {'axes': list(axes), 'panes': list(panes), 'series': list(series)}
    if theme is not None:
        _validate.section_options('theme', theme)
        value['theme'] = _spec.options(theme)
    return _Definition(_spec.json_copy(value))


def add_axis(definition, axis_id, *, dimension=None, **options):
    if not isinstance(axis_id, (XAxisId, YAxisId)):
        raise TypeError('Use a typed XAxisId or YAxisId reference')
    expected = 'x' if isinstance(axis_id, XAxisId) else 'y'
    if dimension is not None and dimension != expected:
        raise ValueError('Axis dimension does not match its typed ID')
    _validate.section_options('axis', options)
    result = _copy(definition)
    result['axes'].append({**_spec.options(options), 'id': str(axis_id), 'dimension': expected})
    return result


def add_pane(definition, pane_id, *, x_axes, y_axes):
    result = _copy(definition)
    result['panes'].append({'id': _id(pane_id, PaneId), 'xAxes': [_axis_id(a, 'x') for a in x_axes], 'yAxes': [_axis_id(a, 'y') for a in y_axes]})
    return result


def _internal_id(prefix, items):
    used = {item['id'] for item in items}
    index = 1
    while f'{prefix}-{index}' in used:
        index += 1
    return f'{prefix}-{index}'


def _default_bindings(definition, x, y, x_axis, y_axis, pane):
    """Fill omitted structure; explicit references retain web edit semantics."""
    if pane is None:
        panes = definition['panes']
        if len(panes) > 1:
            raise ValueError('Multiple panes: specify pane explicitly')
        target = panes[0] if panes else None
        pane_id = target['id'] if target is not None else 'main'
    else:
        pane_id = _id(pane, PaneId)
        target = next((p for p in definition['panes'] if p['id'] == pane_id), None)
        if target is None:
            raise ValueError('Define the explicit pane before using omitted axis references')

    def axis(dimension, value, field):
        if value is not None:
            return _axis_id(value, dimension)
        if target is not None:
            ids = target[dimension + 'Axes']
            if len(ids) != 1:
                raise ValueError(f'Ambiguous {dimension} axis: specify {dimension}_axis explicitly')
            return ids[0]
        candidates = [a for a in definition['axes'] if a['dimension'] == dimension]
        if len(candidates) > 1:
            raise ValueError(f'Multiple {dimension} axes: specify {dimension}_axis explicitly')
        if candidates:
            return candidates[0]['id']
        used = {a['id'] for a in definition['axes']}
        key = dimension if dimension not in used else _internal_id(dimension, definition['axes'])
        definition['axes'].append({'id': key, 'dimension': dimension, 'label': field.name})
        definition._auto_axes.add(key)
        return key

    x_id, y_id = axis('x', x_axis, x), axis('y', y_axis, y)
    if target is None:
        definition['panes'].append({'id': pane_id, 'xAxes': [x_id], 'yAxes': [y_id]})
    return x_id, y_id, pane_id


def add_series(definition, series_id=None, *, type, x, y, x_axis=None, y_axis=None, pane=None, **options):
    # An unknown type is structural, so it fails at the chart boundary.
    if type in _spec.SERIES_TYPES:
        _validate.series_options(type, options)
    result = _copy(definition)
    key = _internal_id(type, result['series']) if series_id is None else _id(series_id, SeriesId)
    # Bind first so invalid field arguments fail before defaults inspect names.
    x_field = _field(result, key, 'x', x)
    y_field = _field(result, key, 'y', y)
    if x_axis is None or y_axis is None or pane is None:
        x_id, y_id, pane_id = _default_bindings(result, x, y, x_axis, y_axis, pane)
    else:
        x_id, y_id, pane_id = _axis_id(x_axis, 'x'), _axis_id(y_axis, 'y'), _id(pane, PaneId)
    item = dict(options)
    for channel in FIELD_CHANNELS:
        if channel in item:
            core_channel = {'color_field': 'colorField', 'baseline_field': 'baselineField'}.get(channel, channel)
            item[channel] = _field(result, key, core_channel, item[channel])
    item = _spec.options(item)
    item.update(id=key, type=type, x=x_field, y=y_field,
                xAxis=x_id, yAxis=y_id, pane=pane_id)
    result['series'].append(item)
    return result


def _remove(definition, section, value):
    result = _copy(definition)
    result[section] = [item for item in result[section] if item['id'] != value]
    if section == 'axes':
        result._auto_axes.discard(str(value))
    if section == 'series':
        result._refs = {key: ref for key, ref in result._refs.items() if key[0] != value}
    return result


def remove_axis(definition, axis_id):
    if not isinstance(axis_id, (XAxisId, YAxisId)):
        raise TypeError('Use a typed XAxisId or YAxisId reference')
    return _remove(definition, 'axes', str(axis_id))


def remove_pane(definition, pane_id):
    return _remove(definition, 'panes', _id(pane_id, PaneId))


def remove_series(definition, series_id):
    return _remove(definition, 'series', _id(series_id, SeriesId))


def _pane_axes(definition, pane_id, axes, dimension):
    result = _copy(definition)
    key = _id(pane_id, PaneId)
    values = [_axis_id(axis, dimension) for axis in axes]
    for pane in result['panes']:
        if pane['id'] == key:
            pane[dimension + 'Axes'] = values
    return result


def set_pane_x_axes(definition, pane_id, axis_ids):
    return _pane_axes(definition, pane_id, axis_ids, 'x')


def set_pane_y_axes(definition, pane_id, axis_ids):
    return _pane_axes(definition, pane_id, axis_ids, 'y')


def _series(definition, series_id, channel, value, field=False):
    result = _copy(definition)
    key = _id(series_id, SeriesId)
    for series in result['series']:
        if series['id'] == key:
            series[channel] = _field(result, key, channel, value) if field else value
    return result


def set_series_pane(definition, series_id, pane_id):
    return _series(definition, series_id, 'pane', _id(pane_id, PaneId))


def set_series_x(definition, series_id, field):
    return _series(definition, series_id, 'x', field, True)


def set_series_y(definition, series_id, field):
    return _series(definition, series_id, 'y', field, True)


def set_series_x_axis(definition, series_id, axis_id):
    return _series(definition, series_id, 'xAxis', _axis_id(axis_id, 'x'))


def set_series_y_axis(definition, series_id, axis_id):
    return _series(definition, series_id, 'yAxis', _axis_id(axis_id, 'y'))


def _move(definition, series_id, target_id, after):
    key, target = _id(series_id, SeriesId), _id(target_id, SeriesId)
    ids = [item['id'] for item in definition['series']]
    if key == target or key not in ids or target not in ids:
        return definition
    result = _copy(definition)
    item = next(item for item in result['series'] if item['id'] == key)
    remaining = [item for item in result['series'] if item['id'] != key]
    index = next(i for i, item in enumerate(remaining) if item['id'] == target) + int(after)
    result['series'] = remaining[:index] + [item] + remaining[index:]
    return result


def move_series_before(definition, series_id, before_series_id):
    return _move(definition, series_id, before_series_id, False)


def move_series_after(definition, series_id, after_series_id):
    return _move(definition, series_id, after_series_id, True)


def bind_definition(definition, source):
    """Validate Python field ownership/types; never place references on the wire."""
    owner = getattr(definition, '_owner', None)
    if owner is not None and owner is not source._owner:
        raise ValueError('Definition belongs to another source')
    types = {}
    for ref in getattr(definition, '_refs', {}).values():
        source.resolve(ref)
        types[ref.name] = ref._value_type
    return types
