"""Schema-bound field references, independent of any dataframe implementation."""
from __future__ import annotations
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from numbers import Number
import keyword
import re
import types
from typing import Generic, TypeVar, get_args, get_origin, get_type_hints, Union
from . import _spec

V = TypeVar('V', covariant=True)
S = TypeVar('S', bound='Schema')


@dataclass(frozen=True)
class Column(Generic[V]):
    name: str
    _value_type: object = object
    _owner: object | None = None


def column(name: str, value_type: type[V]) -> Column[V]:
    """Declare an alias for a nonidentifier dataframe column inside a Schema."""
    return Column(name, value_type)


class Schema:
    """Declare attributes as Column[float], Column[str] or Column[datetime]."""
    def __setattr__(self, name: str, value: object) -> None:
        raise AttributeError('Schema column bindings are read-only')


def _kind(annotation):
    args = get_args(annotation)
    if args and (get_origin(annotation) in (types.UnionType, Union)):
        kinds = {_kind(arg) for arg in args if arg is not type(None)}
        if len(kinds) != 1:
            raise TypeError('A schema column cannot mix numeric, categorical and temporal values')
        return kinds.pop()
    if annotation in (float, int, bool):
        return 'numeric'
    if annotation is str:
        return 'text'
    if annotation in (date, datetime):
        return 'time'
    if annotation is object:
        return 'any'
    raise TypeError('Use Column[float], Column[str], Column[datetime], or their nullable forms')


class DynamicColumns(Schema):
    def __init__(self, source):
        object.__setattr__(self, '_source', source)

    def __getattr__(self, name: str) -> Column[object]:
        return self[name]

    def __getitem__(self, name: str) -> Column[object]:
        if name not in self._source._store:
            raise AttributeError(f'Unknown column {name!r}; available: {", ".join(self._source._store)}')
        return Column(name, object, self._source._owner)

    def __dir__(self):
        return sorted(set(super().__dir__()) | set(self._source._store))

    def numeric(self, name: str) -> Column[float]:
        ref = Column(name, float, self._source._owner)
        self._source.resolve(ref)
        return ref

    def categorical(self, name: str) -> Column[str]:
        ref = Column(name, str, self._source._owner)
        self._source.resolve(ref)
        return ref

    def temporal(self, name: str) -> Column[datetime]:
        ref = Column(name, datetime, self._source._owner)
        self._source.resolve(ref)
        return ref


class Source(Generic[S]):
    def __init__(self, data, schema=None, *, column_names=None, _owner=None):
        self._store = data if isinstance(data, _spec.ColumnStore) else _spec.columns(data, column_names)
        self._owner = _owner if _owner is not None else object()
        self._schema = schema
        self._column_names = column_names
        self._declared = {}
        if schema is None:
            self._columns = DynamicColumns(self)
        else:
            if not isinstance(schema, type) or not issubclass(schema, Schema):
                raise TypeError('schema must be a Schema subclass')
            hints = get_type_hints(schema)
            instance = object.__new__(schema)
            for attribute, hint in hints.items():
                if attribute.startswith('_'):
                    continue
                if get_origin(hint) is not Column:
                    raise TypeError(f'Schema member {attribute} must be annotated Column[...]')
                default = getattr(schema, attribute, None)
                name = default.name if isinstance(default, Column) else attribute
                if name not in self._store:
                    raise ValueError(f'Schema column {name!r} is missing; available: {", ".join(self._store)}')
                value_type = get_args(hint)[0]
                _kind(value_type)
                if name in self._declared and _kind(self._declared[name]) != _kind(value_type):
                    raise TypeError(f'Conflicting schema types for {name!r}')
                self._declared[name] = value_type
                object.__setattr__(instance, attribute, Column(name, value_type, self._owner))
            if not any(not name.startswith('_') for name in hints):
                raise TypeError('Schema needs at least one Column annotation')
            self._columns = instance

    @property
    def columns(self) -> S:
        return self._columns

    def resolve(self, value: str | Column[object]) -> str:
        if isinstance(value, Column):
            if value._owner is not self._owner:
                raise ValueError(f'Column {value.name!r} belongs to another source; use this chart\'s columns')
            if value.name not in self._store:
                raise ValueError(f'Missing data column: {value.name}')
            self.check(value.name, value._value_type)
            return value.name
        if isinstance(value, str) and self._schema is None:
            if value not in self._store:
                raise ValueError(f'Missing data column: {value}; available: {", ".join(self._store)}')
            return value
        raise TypeError('Schema-bound charts require column references, for example chart.columns.value')

    def check(self, name, value_type=None):
        if name not in self._store:
            raise ValueError(f'Missing data column: {name}')
        expected = _kind(value_type if value_type is not None else self._declared.get(name, object))
        actual = self._store[name]
        actual.declare(expected)
        kind = 'time' if actual.temporal else actual.kind
        if expected != 'any' and kind != expected and not (expected == 'numeric' and kind == 'range'):
            raise TypeError(f'Column {name!r}: schema expects {expected}, received {kind}')

    def define_chart(self, **definition):
        from ._definition import define_chart
        result = define_chart(**definition)
        result._owner = self._owner
        return result

    def with_data(self, data) -> Source[S]:
        return Source(data, self._schema, column_names=self._column_names, _owner=self._owner)


def define_source(data, *, schema=None, column_names=None):
    return Source(data, schema, column_names=column_names)


def schema_code(data, *, name='Columns') -> str:
    """Generate an inline declaration for static completion; never writes files."""
    if not name.isidentifier() or keyword.iskeyword(name):
        raise ValueError('Schema name must be a Python class identifier')
    store = _spec.columns(data)
    lines = ['from datetime import datetime', 'import kvickchart as kc', '', f'class {name}(kc.Schema):']
    used = set()
    for key in store:
        attribute = re.sub(r'\W+', '_', key)
        if not attribute.isidentifier() or keyword.iskeyword(attribute) or attribute.startswith('_'):
            attribute = 'column_' + attribute.lstrip('_')
        candidate, index = attribute, 2
        while candidate in used:
            candidate = f'{attribute}_{index}'
            index += 1
        attribute = candidate
        used.add(attribute)
        raw = store.raw[key]
        if isinstance(raw, _spec.RangeField):
            type_name = 'datetime' if raw.temporal else 'float'
        else:
            dtype = getattr(raw, 'dtype', getattr(raw, 'type', None))
            dtype_name = str(dtype).lower()
            dtype_kind = getattr(dtype, 'kind', None)
            inferred = None
            if dtype_kind == 'M' or dtype_name.startswith(('datetime', 'timestamp', 'date32', 'date64')) or dtype_name == 'date':
                inferred = 'datetime'
            elif dtype_name in ('str', 'string', 'category', 'categorical', 'large_string', 'string_view') or dtype_name.startswith(('enum', 'dictionary', 'string[')):
                inferred = 'str'
            elif dtype_kind in ('b', 'i', 'u', 'f', 'm') or dtype_name.startswith(('int', 'uint', 'float', 'double', 'decimal', 'bool', 'duration', 'timedelta')):
                inferred = 'float'
            # Bound sampling avoids copying entire frames just for editor hints.
            if hasattr(raw, 'iloc'):
                sample = raw.iloc[:64]
            elif hasattr(raw, '__getitem__'):
                sample = raw[:64]
            elif isinstance(raw, (Number, Decimal, str, datetime, date)):
                sample = raw
            else:
                sample = None
            try:
                col = _spec.Column(sample) if sample is not None else None
                type_name = 'datetime' if col is not None and col.temporal else 'str' if col is not None and col.kind == 'text' else 'float' if col is not None else 'object'
            except (TypeError, ValueError):
                type_name = 'object'
            if inferred is not None:
                type_name = inferred
        alias = f' = kc.column({key!r}, {type_name})' if attribute != key else ''
        lines.append(f'    {attribute}: kc.Column[{type_name}]{alias}')
    if not any('kc.Column[datetime]' in line for line in lines):
        lines = lines[1:]
    return '\n'.join(lines) + '\n'
