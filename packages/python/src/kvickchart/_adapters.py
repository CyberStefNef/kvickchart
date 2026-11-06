"""Lazy interoperability. Optional libraries are imported only for their inputs."""
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from numbers import Number
from typing import Any


@dataclass
class AdaptedColumn:
    values: Any
    temporal: bool = False
    text: bool = False
    categories: list[str] | None = None


def _numpy():
    try:
        import numpy as np
    except ImportError as error:
        raise ImportError('This array input needs NumPy; install kvickchart[numpy]') from error
    return np


def _arrow():
    try:
        import pyarrow as pa
    except ImportError as error:
        raise ImportError('Arrow interchange needs kvickchart[arrow], or pass named ordinary columns') from error
    return pa


def _numpy_column(values):
    np = _numpy()
    values = np.asanyarray(values)
    if values.ndim == 0:
        values = values.reshape(1)
    if values.ndim != 1:
        raise TypeError('A chart column must be one-dimensional; supply a frame or named columns for matrices')
    if len(values) > 20_000_000:
        raise ValueError('A column exceeds 20,000,000 values')
    kind = values.dtype.kind
    if kind == 'c':
        raise TypeError('Complex values need an explicit real, imaginary or magnitude projection')
    if kind in 'Mm':
        temporal = kind == 'M'
        unit, multiple = np.datetime_data(values.dtype)
        factors = {'W': 604800000., 'D': 86400000., 'h': 3600000., 'm': 60000., 's': 1000., 'ms': 1., 'us': .001, 'ns': .000001, 'ps': .000000001}
        mask = np.ma.getmaskarray(values) if np.ma.isMaskedArray(values) else np.zeros(values.shape, dtype=bool)
        values = np.asarray(values.data) if np.ma.isMaskedArray(values) else values
        missing = np.isnat(values) | mask
        if unit in factors:
            result = values.astype('int64').astype('float64') * (factors[unit] * multiple)
        else:
            target = 'datetime64[ms]' if temporal else 'timedelta64[ms]'
            result = values.astype(target).astype('int64').astype('float64')
        result[missing] = np.nan
        return AdaptedColumn(result, temporal=temporal)
    if np.ma.isMaskedArray(values):
        if kind in 'biuf':
            return AdaptedColumn(np.asarray(values.astype('float64').filled(np.nan)))
        raw = np.asarray(values.data, dtype=object).tolist()
        mask = np.ma.getmaskarray(values).tolist()
        return AdaptedColumn([None if hidden else item for item, hidden in zip(raw, mask)], text=kind in 'SU')
    if kind in 'biuf':
        # Native float64 contiguous inputs retain their backing storage.
        return AdaptedColumn(np.ascontiguousarray(values, dtype='float64'))
    if kind == 'S':
        return AdaptedColumn([v.decode('utf8') for v in values.tolist()], text=True)
    return AdaptedColumn(values.tolist(), text=kind == 'U')


def adapt_column(values):
    module = type(values).__module__.split('.')[0]
    graph = getattr(values, '__dask_graph__', None)
    nested_graph = getattr(getattr(values, 'data', None), '__dask_graph__', None) if module == 'xarray' else None
    if (callable(graph) and graph() is not None) or (callable(nested_graph) and nested_graph() is not None):
        raise TypeError('Compute the selected lazy array explicitly before plotting')
    if isinstance(values, (datetime, date, timedelta, Decimal, str, bytes)):
        return AdaptedColumn([values.decode('utf8') if isinstance(values, bytes) else values])
    if module == 'pandas' and type(values).__name__ in ('NAType', 'NaTType'):
        return AdaptedColumn([None])
    if module == 'numpy':
        return _numpy_column(values)
    if module == 'pandas':
        import pandas as pd
        from pandas.api.types import is_numeric_dtype, is_datetime64_any_dtype, is_timedelta64_dtype
        if isinstance(values, pd.MultiIndex):
            return AdaptedColumn([str(v) for v in values], text=True)
        dtype = values.dtype
        if isinstance(dtype, pd.PeriodDtype):
            converted = values.dt.to_timestamp() if isinstance(values, pd.Series) else values.to_timestamp()
            return adapt_column(converted)
        if isinstance(dtype, pd.IntervalDtype):
            return AdaptedColumn([None if pd.isna(v) else str(v) for v in values], text=True)
        if isinstance(dtype, pd.CategoricalDtype):
            categories = [str(v) for v in getattr(values, 'cat', values).categories]
            items = [None if pd.isna(v) else str(v) for v in values]
            return AdaptedColumn(items, categories=categories, text=True)
        if is_datetime64_any_dtype(dtype):
            # UTC conversion handles both naive values (defined as UTC) and zones.
            index = pd.DatetimeIndex(values)
            if index.tz is not None:
                index = index.tz_convert('UTC').tz_localize(None)
            return _numpy_column(index.to_numpy())
        if is_timedelta64_dtype(dtype):
            return _numpy_column(values.to_numpy())
        if is_numeric_dtype(dtype):
            return _numpy_column(values.to_numpy(dtype='float64', na_value=float('nan')))
        items = values.to_numpy(dtype=object, na_value=None).tolist()
        return AdaptedColumn(items, text=isinstance(dtype, pd.StringDtype))
    if module == 'polars':
        import polars as pl
        if isinstance(values, pl.LazyFrame):
            raise TypeError('Collect a Polars LazyFrame explicitly before plotting; KvickChart does not run queries implicitly')
        dtype = values.dtype
        if dtype == pl.Categorical or isinstance(dtype, pl.Enum):
            items = values.cast(pl.String).to_list()
            categories = dtype.categories.to_list() if isinstance(dtype, pl.Enum) else list(dict.fromkeys(v for v in items if v is not None))
            return AdaptedColumn(items, categories=categories, text=True)
        if isinstance(dtype, (pl.Datetime, pl.Duration)) or dtype == pl.Time:
            try:
                np = _numpy()
                raw = values.cast(pl.Int64).to_numpy().astype('float64')
                unit = dtype.time_unit if dtype != pl.Time else 'ns'
                return AdaptedColumn(raw * {'ms': 1., 'us': .001, 'ns': .000001}[unit], temporal=isinstance(dtype, pl.Datetime))
            except ImportError:
                return AdaptedColumn(values.to_list())
        if dtype.is_numeric() or dtype == pl.Boolean:
            try:
                return _numpy_column(values.to_numpy())
            except ImportError:
                return AdaptedColumn(values.to_list())
        # Dates/timestamps retain timezone information; nulls remain None.
        return AdaptedColumn(values.to_list(), temporal=dtype == pl.Date, text=dtype == pl.String)
    if module == 'pyarrow' or hasattr(values, '__arrow_c_array__'):
        pa = _arrow()
        if isinstance(values, pa.Scalar):
            return AdaptedColumn([values.as_py()], text=str(values.type) in ('string','large_string','string_view'))
        if not isinstance(values, (pa.Array, pa.ChunkedArray)):
            values = pa.array(values)
        if pa.types.is_dictionary(values.type):
            chunks = values.chunks if isinstance(values, pa.ChunkedArray) else [values]
            categories = list(dict.fromkeys(str(v) for chunk in chunks for v in chunk.dictionary.to_pylist()))
            return AdaptedColumn([None if v is None else str(v) for v in values.to_pylist()], categories=categories, text=True)
        if pa.types.is_integer(values.type) or pa.types.is_floating(values.type) or pa.types.is_boolean(values.type) or pa.types.is_timestamp(values.type) or pa.types.is_date(values.type) or pa.types.is_duration(values.type):
            try:
                return _numpy_column(values.to_numpy(zero_copy_only=False))
            except ImportError:
                pass
        return AdaptedColumn(values.to_pylist(), text=str(values.type) in ('string','large_string','string_view'))
    if module == 'scipy' and hasattr(values, 'toarray'):
        raise TypeError('Sparse arrays are not implicitly densified; select and explicitly densify the required columns')
    if hasattr(values, '__dlpack_device__'):
        device, _ = values.__dlpack_device__()
        if device != 1:
            raise TypeError('GPU arrays are not copied to the CPU implicitly; transfer the selected data explicitly')
    if hasattr(values, '__cuda_array_interface__'):
        raise TypeError('GPU arrays require an explicit CPU transfer before plotting')
    if hasattr(values, '__array__') or hasattr(values, '__array_interface__'):
        return _numpy_column(values)
    if hasattr(values, '__dlpack__'):
        return _numpy_column(_numpy().from_dlpack(values))
    if module == 'xarray' and hasattr(values, 'to_numpy'):
        return _numpy_column(values.to_numpy())
    if isinstance(values, Number) or isinstance(values, (datetime, date)):
        return AdaptedColumn([values])
    return AdaptedColumn(values)


def frame_columns(data, column_names=None):
    module = type(data).__module__.split('.')[0]
    if module == 'dask':
        raise TypeError('Compute the selected lazy dataframe explicitly before plotting')
    if module == 'xarray':
        if hasattr(data, 'data_vars'):
            return {name: data[name] for name in list(data.data_vars) + [key for key in data.coords if key not in data.data_vars]}
        return None
    if isinstance(data, Mapping) and module != 'xarray':
        return data
    if isinstance(data, (list, tuple)) and data and isinstance(data[0], Mapping):
        if not all(isinstance(row, Mapping) for row in data):
            raise TypeError('Row data must contain only mappings')
        names = list(dict.fromkeys(key for row in data for key in row))
        return {name: _row_values(data, name) for name in names}
    if module == 'polars':
        import polars as pl
        if isinstance(data, pl.LazyFrame):
            raise TypeError('Call collect() on a Polars LazyFrame explicitly before plotting')
        if isinstance(data, pl.DataFrame):
            return {key: data.get_column(key) for key in data.columns}
        return None
    if module == 'pandas':
        import pandas as pd
        if isinstance(data, pd.DataFrame):
            if not data.columns.is_unique:
                raise ValueError('DataFrame column names must be unique')
            names = [str(key) for key in data.columns]
            if len(set(names)) != len(names):
                raise ValueError('DataFrame column names collide after conversion to strings')
            return {name: data[key] for name, key in zip(names, data.columns)}
        return None
    if module == 'pyarrow' or hasattr(data, '__arrow_c_stream__'):
        pa = _arrow()
        if isinstance(data, (pa.Array, pa.ChunkedArray, pa.Scalar)):
            return None
        if not isinstance(data, (pa.Table, pa.RecordBatch)):
            data = pa.table(data)
        if len(set(data.column_names)) != len(data.column_names):
            raise ValueError('Arrow column names must be unique')
        return {name: data.column(index) for index, name in enumerate(data.column_names)}
    if module == 'numpy' or hasattr(data, '__array_interface__'):
        np = _numpy()
        values = np.asanyarray(data)
        if values.dtype.names:
            return {name: values[name] for name in values.dtype.names}
        if values.ndim == 2:
            names = list(column_names) if column_names is not None else [f'column_{i}' for i in range(values.shape[1])]
            if len(names) != values.shape[1] or len(set(names)) != len(names):
                raise ValueError('Matrix column names must match its width and be unique')
            return {name: values[:, i] for i, name in enumerate(names)}
    if module == 'xarray' and hasattr(data, 'data_vars'):
        return {name: data[name] for name in list(data.data_vars) + [key for key in data.coords if key not in data.data_vars]}
    if hasattr(data, '__dataframe__'):
        try:
            from pandas.api.interchange import from_dataframe
        except ImportError as error:
            raise ImportError('Dataframe interchange needs kvickchart[pandas], or pass a mapping of columns') from error
        return frame_columns(from_dataframe(data), column_names)
    return None


def _row_values(rows, name):
    return (row.get(name) for row in rows)


def default_index(values):
    if type(values).__module__.split('.')[0] != 'pandas':
        return None
    import pandas as pd
    if not isinstance(values, (pd.Series, pd.DataFrame)):
        return None
    index = values.index
    if isinstance(index, pd.RangeIndex) and index.start == 0 and index.step == 1:
        return None
    return index
