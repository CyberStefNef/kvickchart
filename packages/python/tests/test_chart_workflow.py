from array import array
from datetime import datetime
import unittest
import kvickchart as kc


class Measurements(kc.Schema):
    time: kc.Column[datetime]
    value: kc.Column[float]
    other: kc.Column[float]
    label: kc.Column[str]


class ChartWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.data={'time':[datetime(2025,1,1)],'value':array('d',[1.]),'other':[2.],'label':['A']}

    def test_single_chart_owns_typed_columns_and_immutable_edits(self):
        base=kc.Chart(data=self.data,schema=Measurements)
        line=base.add_series(type='line',x=base.columns.time,y=base.columns.value)
        combined=line.add_series(type='scatter',x=line.columns.time,y=line.columns.other)
        self.assertEqual(base.definition['series'],[])
        self.assertEqual(len(line.definition['series']),1)
        self.assertEqual(len(combined.definition['series']),2)
        self.assertEqual(combined.definition['axes'][0]['type'],'time')
        self.assertIs(combined.columns,base.columns)
        self.assertEqual(combined._figure_id,base._figure_id)
        self.assertIs(combined.data['value'],self.data['value'])
        self.assertEqual(len(combined.definition['axes']),2)
        self.assertEqual(len(combined.definition['panes']),1)
        self.assertEqual([a['label'] for a in combined.definition['axes']],['time','value'])
        snapshot=combined.definition
        snapshot['series'].clear()
        self.assertEqual(len(combined.definition['series']),2)

    def test_foreign_columns_fail_without_changing_the_original(self):
        first=kc.Chart(data=self.data,schema=Measurements)
        second=kc.Chart(data=self.data,schema=Measurements)
        with self.assertRaisesRegex(ValueError,'another source'):
            first.add_series(type='line',x=first.columns.time,y=second.columns.value)
        self.assertEqual(first.definition['series'],[])
        with self.assertRaises(TypeError):
            first.add_series(type='line',x='time',y='value')

    def test_removed_and_rebound_fields_do_not_block_data_replacement(self):
        c=kc.Chart(data={'x':[0.],'a':[1.],'b':[2.]})
        first,second=kc.SeriesId('first'),kc.SeriesId('second')
        c=c.add_series(first,type='line',x=c.columns.x,y=c.columns.a)
        c=c.add_series(second,type='line',x=c.columns.x,y=c.columns.b)
        c=c.remove_series(first)
        c=c.set_series_y(second,c.columns.b)
        updated=c.set_data({'x':[1.],'b':[3.]})
        updated._snapshot()
        self.assertNotIn('a',updated._binding_types)
        self.assertIn('a',c.data)
        rebound=kc.Chart(data={'x':[0.],'a':[1.],'b':[2.]})
        rebound=rebound.add_series(first,type='line',x=rebound.columns.x,y=rebound.columns.a)
        rebound=rebound.set_series_y(first,rebound.columns.b)
        rebound=rebound.set_data({'x':[1.],'b':[4.]})
        rebound._snapshot()
        self.assertNotIn('a',rebound._binding_types)

    def test_replacement_source_rebinds_retained_references(self):
        shared=kc.define_source(self.data,schema=Measurements)
        c=kc.Chart(data=shared)
        trend=kc.SeriesId('trend')
        c=c.add_series(trend,type='line',x=c.columns.time,y=c.columns.value)
        replacement=kc.define_source(dict(self.data,value=[5.]),schema=Measurements)
        updated=c.set_data(replacement)
        updated=updated.set_series_y(trend,updated.columns.other)
        updated._snapshot()
        with self.assertRaisesRegex(ValueError,'another source'):
            updated.set_series_y(trend,shared.columns.value)
        self.assertEqual(c.definition['series'][0]['y'],'value')
        with self.assertRaises(TypeError):
            c.set_data(dict(self.data,value=['bad']))

    def test_standalone_definition_and_shared_source_remain_optional(self):
        source=kc.define_source(self.data,schema=Measurements)
        d=source.define_chart()
        d=kc.add_series(d,type='line',x=source.columns.time,y=source.columns.value)
        c=kc.Chart(data=source,definition=d)
        c=c.add_series(type='scatter',x=c.columns.time,y=c.columns.other)
        c._snapshot()
        self.assertEqual(len(d['series']),1)
        self.assertEqual(len(c.definition['series']),2)

    def test_theme_is_available_on_the_chart_without_a_definition_variable(self):
        base=kc.Chart(data=self.data,schema=Measurements,theme={'background':'#fff'})
        changed=base.with_options(theme={'background':'#000'})
        self.assertEqual(base.definition['theme']['background'],[1.,1.,1.,1.])
        self.assertEqual(changed.definition['theme']['background'],[0.,0.,0.,1.])
        self.assertIs(changed._columns,base._columns)

    def test_boolean_options_are_not_coerced_to_numbers(self):
        chart=kc.Chart(data=self.data,schema=Measurements,interaction={'tooltip':False,'drag_pan':False})
        chart=chart.add_series(type='line',x=chart.columns.time,y=chart.columns.value,markers=False)
        chart=chart.with_options(layout={'legend':False},theme={'grid':{'horizontal':False}})
        metadata,_=chart._snapshot()
        self.assertIs(metadata['interaction']['tooltip'],False)
        self.assertIs(metadata['interaction']['dragPan'],False)
        self.assertIs(metadata['definition']['series'][0]['markers'],False)
        self.assertIs(metadata['layout']['legend'],False)
        self.assertIs(metadata['definition']['theme']['grid']['horizontal'],False)
