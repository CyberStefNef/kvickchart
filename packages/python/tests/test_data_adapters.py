"""Test actual ecosystem objects rather than mocks of their array interfaces."""
from array import array
from datetime import datetime, timezone
from importlib.util import find_spec
import math
import unittest
import kvickchart as kc
from chart_fixture import chart_fixture


def numeric(chart, name='y'):
    spec, blob = chart._snapshot()
    descriptor = next(c for c in spec['columns'] if c['name'] == name)
    values = array('d')
    values.frombytes(blob[descriptor['offset']:descriptor['offset'] + descriptor['byteLength']])
    return list(values)


class NullableLabels(kc.Schema):
    label: kc.Column[str | None]
    value: kc.Column[float]


def check_nullable_text(test, values):
    chart=kc.Chart(data={'label':values,'value':[1.]*len(values)},schema=NullableLabels)
    chart=chart.add_series(type='bar',x=chart.columns.label,y=chart.columns.value)
    spec,_=chart._snapshot()
    test.assertEqual(spec['columns'][0]['kind'],'text')
    test.assertEqual(spec['definition']['axes'][0]['type'],'category')


@unittest.skipUnless(find_spec('numpy'), 'optional NumPy integration')
class NumPyTests(unittest.TestCase):
    def test_missing_text_keeps_its_declared_dtype(self):
        import numpy as np
        for values in (np.array([],dtype='U'),np.ma.array(['A'],mask=[True])):
            check_nullable_text(self,values)

    def test_float64_buffers_keep_storage_and_inputs_are_not_mutated(self):
        import numpy as np
        values = np.array([1., 2., 3.])
        chart = kc.plot(values)
        self.assertTrue(np.shares_memory(np.asarray(chart._columns['y'].values), values))
        self.assertEqual(numeric(chart), [1, 2, 3])
        np.testing.assert_array_equal(values, [1, 2, 3])

    def test_dtypes_strides_byte_order_masks_and_missing(self):
        import numpy as np
        for values in (np.array([1, 2, 3], dtype='int64'), np.array([1, 2, 3], dtype='float32'), np.arange(1., 7.)[::2], np.array([1., 2.], dtype='>f8')):
            self.assertEqual(numeric(kc.plot(values)), values.tolist())
        values = numeric(kc.plot(np.ma.array([1, 2, 3], mask=[False, True, False])))
        self.assertTrue(math.isnan(values[1]))
        with self.assertRaisesRegex(TypeError, 'Complex'):
            kc.plot(np.array([1+2j]))

    def test_datetime_and_timedelta_nat(self):
        import numpy as np
        values = np.array(['2025-01-01', 'NaT'], dtype='datetime64[ns]')
        chart = kc.plot(values, [1, 2])
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['type'], 'time')
        self.assertEqual(numeric(chart, 'x')[0], 1735689600000)
        self.assertTrue(math.isnan(numeric(chart, 'x')[1]))
        self.assertEqual(numeric(kc.plot(np.array([1, 2], dtype='timedelta64[s]'))), [1000, 2000])

    def test_masked_categories_temporal_precision_and_core_options(self):
        import numpy as np
        c = kc.plot(np.ma.array(['A', 'B', 'C'], mask=[False, True, False]), [1, 2, 3], kind='bar')
        self.assertEqual(c._snapshot()[0]['definition']['axes'][0]['categories'], ['A', 'C'])
        c = kc.plot(np.ma.array([b'A', b'\xff', b'C'], mask=[False, True, False]), [1, 2, 3], kind='bar')
        self.assertEqual(c._snapshot()[0]['definition']['axes'][0]['categories'], ['A', 'C'])
        values = np.array(['2025-01-01T00:00:00.123456', '2025-01-01T00:00:00.123457'], dtype='datetime64[us]')
        c = kc.plot(values, [1, 2])
        self.assertGreater(numeric(c, 'x')[1], numeric(c, 'x')[0])
        definition = c.definition
        definition['axes'][0].update(tickCount=np.int64(3),resetDomain=[values[0],values[1]])
        c = c.with_definition(definition)
        self.assertEqual(c._snapshot()[0]['definition']['axes'][0]['tickCount'], 3)

    def test_object_categories_with_nan_and_temporal_scalars(self):
        import numpy as np
        chart = kc.plot(np.array(['A', np.nan, 'B'], dtype=object), [1, 2, 3], kind='bar')
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['categories'], ['A', 'B'])
        chart = kc.plot(np.array([np.datetime64('2025-01-01'), None], dtype=object), [1, 2])
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['type'], 'time')
        self.assertEqual(numeric(chart, 'x')[0], 1735689600000)

    def test_structured_arrays_matrices_and_array_protocol(self):
        import numpy as np
        structured = np.array([(1., 2.), (3., 4.)], dtype=[('time', 'f8'), ('value', 'f8')])
        self.assertEqual(numeric(kc.plot(structured, x='time', y='value'), 'value'), [2, 4])
        chart = chart_fixture(np.array([[1.,2.],[3.,4.]]),column_names=['t','v'],x='t',y='v')
        self.assertEqual(numeric(chart, 'v'), [2, 4])
        self.assertEqual(numeric(chart.set_data(np.array([[5.,6.],[7.,8.]])), 'v'), [6, 8])
        class ArrayLike:
            def __array__(self, dtype=None, copy=None):
                return np.array([1., 2., 3.], dtype=dtype)
        self.assertEqual(numeric(kc.plot(ArrayLike())), [1, 2, 3])


@unittest.skipUnless(find_spec('pandas'), 'optional pandas integration')
class PandasTests(unittest.TestCase):
    def test_missing_text_keeps_its_declared_dtype(self):
        import pandas as pd
        for values in (pd.Series([None],dtype='string'),pd.Series([],dtype='string'),pd.Series(pd.Categorical([None]))):
            check_nullable_text(self,values)

    def test_nullable_numeric_boolean_and_series_index(self):
        import pandas as pd
        arrow = [pd.Series([1, None, 3], dtype='int64[pyarrow]')] if find_spec('pyarrow') else []
        for series in (pd.Series([1, None, 3], dtype='Int64'), pd.Series([1., None, 3.], dtype='Float64'), *arrow):
            values = numeric(kc.plot(series))
            self.assertEqual(values[0], 1)
            self.assertTrue(math.isnan(values[1]))
        self.assertEqual(numeric(kc.plot(pd.Index([1, 2, 3]))), [1, 2, 3])
        self.assertTrue(math.isnan(numeric(kc.plot(pd.Series([True, None], dtype='boolean')))[1]))

    def test_ordered_categories_strings_and_nulls(self):
        import pandas as pd
        values = pd.Series(pd.Categorical(['b', None, 'a'], categories=['c', 'b', 'a'], ordered=True))
        chart = kc.plot(pd.DataFrame({'label': values, 'v': [1, 2, 3]}), x='label', y='v', kind='bar')
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['categories'], ['c', 'b', 'a'])
        chart = kc.plot(pd.DataFrame({'label': pd.Series(['b', None, 'a'], dtype='string'), 'v': [1, 2, 3]}), x='label', y='v', kind='bar')
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['categories'], ['b', 'a'])

    def test_timestamps_timezones_dataframe_projection_and_replacement(self):
        import pandas as pd
        frame = pd.DataFrame({'t': pd.date_range('2025-01-01', periods=3, tz='Europe/Stockholm'), 'v': [1, 2, 3], 'unused': [object(), object(), object()]})
        chart = kc.plot(frame, x='t', y='v')
        spec, _ = chart._snapshot()
        self.assertEqual(spec['definition']['axes'][0]['type'], 'time')
        self.assertEqual([c['name'] for c in spec['columns']], ['t', 'v'])
        self.assertEqual(numeric(chart, 't')[0], datetime(2025, 1, 1, tzinfo=pd.Timestamp('2025-01-01', tz='Europe/Stockholm').tzinfo).timestamp()*1000)
        chart = chart.set_data(frame.iloc[:2])
        self.assertEqual(len(numeric(chart, 'v')), 2)
        self.assertEqual(len(frame), 3)


@unittest.skipUnless(find_spec('polars'), 'optional Polars integration')
class PolarsTests(unittest.TestCase):
    def test_missing_text_keeps_its_declared_dtype(self):
        import polars as pl
        for values in (pl.Series([None],dtype=pl.String),pl.Series([],dtype=pl.String)):
            check_nullable_text(self,values)

    def test_frames_series_nulls_and_categorical_enum(self):
        import polars as pl
        self.assertTrue(math.isnan(numeric(kc.plot(pl.Series([1, None, 3])))[1]))
        for dtype in (pl.Categorical, pl.Enum(['c', 'b', 'a'])):
            frame = pl.DataFrame({'label': pl.Series(['b', 'a', None], dtype=dtype), 'v': [1., 2., 3.]})
            chart = kc.plot(frame, x='label', y='v', kind='bar')
            self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['type'], 'category')
            self.assertIn('b', chart._snapshot()[0]['definition']['axes'][0]['categories'])
        with self.assertRaisesRegex(TypeError, 'collect'):
            kc.define_source(frame.lazy())

    def test_timezone_and_multiple_chunks(self):
        import polars as pl
        frame = pl.DataFrame({'t': [datetime(2025, 1, 1, tzinfo=timezone.utc), datetime(2025, 1, 2, tzinfo=timezone.utc)], 'v': [1, None]})
        chart = kc.plot(frame, x='t', y='v')
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['type'], 'time')
        values = pl.concat([pl.Series([1., 2.]), pl.Series([3., None])], rechunk=False)
        self.assertEqual(numeric(kc.plot(values))[:3], [1, 2, 3])


@unittest.skipUnless(find_spec('pyarrow'), 'optional Arrow integration')
class ArrowTests(unittest.TestCase):
    def test_missing_text_keeps_its_declared_dtype(self):
        import pyarrow as pa
        for values in (pa.array([None],type=pa.string()),pa.array([],type=pa.string())):
            check_nullable_text(self,values)

    def test_tables_record_batches_arrays_chunks_and_nulls(self):
        import pyarrow as pa
        for values in (pa.array([1., None, 3.]), pa.chunked_array([[1., None], [3.]])):
            self.assertTrue(math.isnan(numeric(kc.plot(values))[1]))
        for frame in (pa.table({'x': [1, 2], 'v': [3, 4]}), pa.record_batch({'x': [1, 2], 'v': [3, 4]})):
            self.assertEqual(numeric(kc.plot(frame, x='x', y='v'), 'v'), [3, 4])

    def test_dictionary_and_timestamp_columns(self):
        import pyarrow as pa
        values = pa.array(['b', 'a', None]).dictionary_encode()
        frame = pa.table({'label': values, 'value': [1, 2, 3]})
        chart = kc.plot(frame, x='label', y='value', kind='bar')
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['categories'], ['b', 'a'])
        chart = kc.plot(pa.array([datetime(2025, 1, 1, tzinfo=timezone.utc)], type=pa.timestamp('ns', 'UTC')), [1])
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['type'], 'time')


@unittest.skipUnless(find_spec('scipy'), 'optional SciPy integration')
class SciPyTests(unittest.TestCase):
    def test_dense_results_and_explicit_sparse_policy(self):
        from scipy import linalg, sparse
        self.assertEqual(numeric(kc.plot(linalg.solve([[1., 0.], [0., 1.]], [2., 3.]))), [2, 3])
        with self.assertRaisesRegex(TypeError, 'densified'):
            kc.plot(sparse.csr_array([[1., 2.]]))


@unittest.skipUnless(find_spec('numba'), 'optional Numba integration')
class NumbaTests(unittest.TestCase):
    def test_compiled_numpy_result(self):
        import numba
        import numpy as np
        @numba.njit
        def compute(values):
            return values * 2
        self.assertEqual(numeric(kc.plot(compute(np.array([1., 2., 3.])))), [2, 4, 6])

@unittest.skipUnless(find_spec('xarray'), 'optional xarray integration')
class XarrayTests(unittest.TestCase):
    def test_coordinates_and_one_dimensional_data(self):
        import xarray as xr
        data = xr.Dataset({'temperature': ('time', [1., 2., 3.])}, coords={'time': [0, 1, 2]})
        self.assertEqual(numeric(kc.plot(data, x='time', y='temperature'), 'temperature'), [1, 2, 3])
        self.assertEqual(numeric(kc.plot(data['temperature'])), [1, 2, 3])

@unittest.skipUnless(find_spec('pandas'), 'optional pandas index integration')
class PandasIndexTests(unittest.TestCase):
    def test_series_and_frame_use_nondefault_indexes(self):
        import pandas as pd
        series = pd.Series([3., 4.], index=pd.date_range('2025-01-01', periods=2))
        self.assertEqual(kc.plot(series)._snapshot()[0]['definition']['axes'][0]['type'], 'time')
        frame = pd.DataFrame({'value': [3., 4.]}, index=['A', 'B'])
        self.assertEqual(kc.plot(frame, y='value')._snapshot()[0]['definition']['axes'][0]['categories'], ['A', 'B'])
        self.assertEqual(numeric(kc.plot(pd.Series([3., 4.], index=[10, 20])), 'x'), [10, 20])

    def test_period_interval_and_categorical_indexes(self):
        import pandas as pd
        for index in (pd.CategoricalIndex(['A','B']), pd.IntervalIndex.from_breaks([0,1,2]), pd.MultiIndex.from_tuples([('a',1),('b',2)])):
            self.assertEqual(kc.plot(pd.Series([1,2],index=index))._snapshot()[0]['definition']['axes'][0]['type'], 'category')
        self.assertEqual(kc.plot(pd.Series([1,2],index=pd.period_range('2025-01',periods=2,freq='M')))._snapshot()[0]['definition']['axes'][0]['type'], 'time')


if __name__ == '__main__':
    unittest.main()
