from datetime import datetime, timezone
import unittest
import kvickchart as kc
from chart_fixture import chart_fixture

class Measurements(kc.Schema):
    time: kc.Column[datetime]
    value: kc.Column[float]
    label: kc.Column[str]
    gross_profit: kc.Column[float] = kc.column('gross profit', float)

class TypedApiTests(unittest.TestCase):
    def setUp(self):
        self.data = {'time':[datetime(2025,1,1,tzinfo=timezone.utc)],'value':[1.],'label':['A'],'gross profit':[2.]}

    def test_columns_are_owned_readonly_and_bind_actual_names(self):
        source=kc.define_source(self.data,schema=Measurements)
        other=kc.define_source(self.data,schema=Measurements)
        definition=source.define_chart()
        definition=kc.add_series(definition,kc.SeriesId('s'),type='line',x=source.columns.time,y=source.columns.gross_profit,x_axis=kc.XAxisId('t'),y_axis=kc.YAxisId('v'),pane=kc.PaneId('p'))
        self.assertEqual(definition['series'][0]['y'],'gross profit')
        with self.assertRaises(AttributeError):
            source.columns.value=source.columns.value
        with self.assertRaisesRegex(ValueError,'another source'):
            kc.Chart(data=other,definition=definition)
        bad=kc.add_series(definition,kc.SeriesId('other'),type='line',x=other.columns.time,y=other.columns.value,x_axis=kc.XAxisId('t'),y_axis=kc.YAxisId('v'),pane=kc.PaneId('p'))
        with self.assertRaisesRegex(ValueError,'another source'):
            kc.Chart(data=source,definition=bad)

    def test_schema_checks_names_and_selected_kinds(self):
        with self.assertRaisesRegex(ValueError,'missing'):
            kc.define_source({'value':[1.]},schema=Measurements)
        with self.assertRaisesRegex(TypeError,'expects numeric'):
            chart_fixture(dict(self.data,value=['bad']),x='time',y='value',schema=Measurements)

    def test_generated_schema_remains_inline(self):
        namespace={}
        exec(kc.schema_code(self.data,name='Generated'),namespace)
        chart=chart_fixture(self.data,x='time',y='gross_profit',schema=namespace['Generated'])
        self.assertEqual(chart.definition['series'][0]['y'],'gross profit')

    def test_typed_ids_reject_plain_strings_and_wrong_directions(self):
        d=kc.define_chart()
        with self.assertRaises(TypeError):
            kc.add_axis(d,'x')
        with self.assertRaises(ValueError):
            kc.add_axis(d,kc.XAxisId('t'),dimension='y')
        with self.assertRaises(TypeError):
            kc.add_pane(d,kc.PaneId('p'),x_axes=[kc.YAxisId('v')],y_axes=[])
        with self.assertRaises(TypeError):
            kc.add_pane(d,'p',x_axes=[],y_axes=[])
        with self.assertRaises(ValueError):
            kc.SeriesId('')

