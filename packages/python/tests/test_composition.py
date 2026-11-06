import json
import math
from datetime import datetime, timezone
from array import array
import unittest
import kvickchart as kc
from chart_fixture import chart_fixture


class CompositionTests(unittest.TestCase):
    def test_mixed_series_share_fields_and_stable_id(self):
        data = array('d', [1, 2, 4])
        chart = chart_fixture({'time': kc.range_field(length=3), 'value': data, 'unused': [object()]}, x='time', y='value', id='trend')
        source = chart._source
        definition = kc.add_series(chart.definition,kc.SeriesId('samples'),type='scatter',x=source.columns.time,y=source.columns.value,x_axis=kc.XAxisId('x'),y_axis=kc.YAxisId('y'),pane=kc.PaneId('main'),color='#f00')
        chart = chart.with_definition(definition)
        spec, blob = chart._snapshot()
        self.assertEqual([s['type'] for s in spec['definition']['series']], ['line', 'scatter'])
        self.assertEqual([c['name'] for c in spec['columns']], ['time', 'value'])
        self.assertEqual(len(blob), 24)
        self.assertIs(chart._columns['value'].values.obj, data)
        identifier = chart._figure_id
        chart = chart.set_data({'time': [0, 1], 'value': [4, 5]})
        self.assertEqual(chart._figure_id, identifier)
        self.assertEqual(chart._snapshot()[0]['columns'][0]['length'], 2)

    def test_custom_axes_panes_theme_and_state(self):
        source = kc.define_source({'t': [1, 2], 'a': [2, 3], 'b': [3, 5]})
        time, price, volume = kc.XAxisId('time'), kc.YAxisId('price'), kc.YAxisId('volume')
        top, bottom = kc.PaneId('top'), kc.PaneId('bottom')
        definition = source.define_chart(theme={'background':kc.color('#fff')})
        definition = kc.add_axis(definition,time,label='Time')
        definition = kc.add_axis(definition,price,side='right',scale={'type':'log'})
        definition = kc.add_axis(definition,volume)
        definition = kc.add_pane(definition,top,x_axes=[time],y_axes=[price])
        definition = kc.add_pane(definition,bottom,x_axes=[time],y_axes=[volume])
        definition = kc.add_series(definition,kc.SeriesId('a'),type='line',x=source.columns.t,y=source.columns.a,x_axis=time,y_axis=price,pane=top)
        definition = kc.add_series(definition,kc.SeriesId('b'),type='bar',x=source.columns.t,y=source.columns.b,x_axis=time,y_axis=volume,pane=bottom)
        chart = kc.Chart(data=source,definition=definition,layout={'pane_weights':{str(top):2,str(bottom):1}},initial_state={'seriesVisibility':{'b':False}},interaction={'wheel_zoom_mode':'xy'})
        spec, _ = chart._snapshot()
        self.assertEqual(spec['layout']['paneWeights'], {str(top): 2, str(bottom): 1})
        self.assertEqual(spec['interaction']['wheelZoomMode'], 'xy')
        self.assertFalse(spec['initialState']['seriesVisibility']['b'])
        self.assertEqual(len(spec['definition']['axes']), 3)

    def test_raw_core_definition_is_preserved_without_side_effects(self):
        definition = {'axes': [{'id': 't', 'dimension': 'x'}, {'id': 'v', 'dimension': 'y'}], 'panes': [{'id': 'p', 'xAxes': ['t'], 'yAxes': ['v']}], 'series': [{'id': 's', 'type': 'area', 'x': 'x', 'y': 'y', 'xAxis': 't', 'yAxis': 'v', 'pane': 'p', 'curve': 'step-after', 'transforms': [{'type': 'window', 'field': 'y', 'operation': 'mean', 'size': 2}]}]}
        before = json.dumps(definition)
        chart = kc.Chart(data={'x': [0, 1], 'y': [2, 3]}, definition=definition)
        spec, _ = chart._snapshot()
        self.assertEqual(spec['definition'], definition)
        self.assertEqual(json.dumps(definition), before)

    def test_categories_datetimes_and_nullable_columns(self):
        chart = chart_fixture({'category': ['B', 'A', None], 'value': [1, None, 3]},'bar',x='category',y='value')
        spec, blob = chart._snapshot()
        self.assertEqual(spec['definition']['axes'][0]['categories'], ['B', 'A'])
        self.assertEqual(spec['columns'][0]['kind'], 'text')
        decoded = array('d'); decoded.frombytes(blob[spec['columns'][1]['offset']:])
        self.assertTrue(math.isnan(decoded[1]))
        chart = kc.plot([datetime(2025, 1, 1, tzinfo=timezone.utc), datetime(2025, 1, 2)], [1, 2])
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['type'], 'time')

    def test_cross_reference_and_length_errors_are_synchronous(self):
        with self.assertRaises(ValueError):
            chart_fixture({'x':[1],'y':[1,2]})._snapshot()
        chart = kc.plot([1, 2])
        definition = chart.definition
        definition['series'][0]['y'] = 'missing'
        chart = chart.with_definition(definition)
        with self.assertRaisesRegex(ValueError, 'missing field'):
            chart._snapshot()
        with self.assertRaises(ValueError):
            kc.plot([1, 2], kind='made-up')

    def test_records_scalars_and_category_replacement(self):
        from decimal import Decimal
        from fractions import Fraction
        chart = kc.plot([{'label': 'A', 'value': Decimal('1.5')}, {'label': 'B', 'value': Fraction(3, 2)}], x='label', y='value', kind='bar')
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['categories'], ['A', 'B'])
        chart = chart.set_data({'label': ['C', 'D'], 'value': [3, 4]})
        self.assertEqual(chart._snapshot()[0]['definition']['axes'][0]['categories'], ['C', 'D'])
        self.assertEqual(kc.plot(Decimal('1.5'))._snapshot()[0]['columns'][1]['length'], 1)

    def test_single_value_and_explicit_xy(self):
        self.assertEqual(kc.plot(3, kind='scatter')._snapshot()[0]['columns'][1]['length'], 1)
        self.assertEqual(kc.plot([10, 20], [1, 2])._snapshot()[0]['columns'][0]['kind'], 'numeric')
        self.assertEqual(kc.plot(y=[1, 2])._snapshot()[0]['columns'][0]['kind'], 'range')


if __name__ == '__main__':
    unittest.main()
