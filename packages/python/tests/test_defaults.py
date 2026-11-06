from datetime import datetime, timezone
import unittest
import kvickchart as kc


class DefaultsTests(unittest.TestCase):
    def test_generated_series_ids_avoid_existing_explicit_ids(self):
        source=kc.define_source({'x':[0.],'y':[1.]})
        definition=source.define_chart()
        definition=kc.add_series(definition,kc.SeriesId('line-1'),type='line',x=source.columns.x,y=source.columns.y)
        definition=kc.add_series(definition,type='line',x=source.columns.x,y=source.columns.y)
        self.assertEqual([s['id'] for s in definition['series']],['line-1','line-2'])

    def test_default_axis_types_and_categories_follow_data_replacement(self):
        source=kc.define_source({'time':[datetime(2025,1,1,tzinfo=timezone.utc)],'label':['A'],'value':[1.]})
        d=source.define_chart()
        d=kc.add_series(d,type='line',x=source.columns.time,y=source.columns.value)
        chart=kc.Chart(data=source,definition=d)
        self.assertEqual(chart.definition['axes'][0]['type'],'time')
        category=source.define_chart()
        category=kc.add_series(category,type='bar',x=source.columns.label,y=source.columns.value)
        chart=chart.with_definition(category)
        self.assertEqual(chart.definition['axes'][0]['categories'],['A'])
        replaced=chart.set_data({'time':[datetime(2025,1,2)],'label':['B'],'value':[2.]})
        self.assertEqual(replaced.definition['axes'][0]['categories'],['B'])
        self.assertEqual(chart.definition['axes'][0]['categories'],['A'])
        self.assertEqual(replaced._figure_id,chart._figure_id)

    def test_unique_explicit_layout_is_reused_without_upserting(self):
        source=kc.define_source({'x':[0.],'y':[1.]})
        x,y,p=kc.XAxisId('horizontal'),kc.YAxisId('vertical'),kc.PaneId('custom')
        d=source.define_chart()
        d=kc.add_axis(d,x,label='Keep X')
        d=kc.add_axis(d,y,label='Keep Y')
        d=kc.add_pane(d,p,x_axes=[x],y_axes=[y])
        result=kc.add_series(d,type='line',x=source.columns.x,y=source.columns.y)
        self.assertEqual(result['axes'],d['axes'])
        self.assertEqual(result['panes'],d['panes'])
        self.assertEqual(result['series'][0]['xAxis'],'horizontal')
        self.assertEqual(result['series'][0]['pane'],'custom')

    def test_ambiguous_layouts_require_explicit_references(self):
        source=kc.define_source({'x':[0.],'y':[1.]})
        x,y,y2=kc.XAxisId('x'),kc.YAxisId('y'),kc.YAxisId('y2')
        p,p2=kc.PaneId('p'),kc.PaneId('p2')
        d=source.define_chart()
        d=kc.add_axis(d,x)
        d=kc.add_axis(d,y)
        d=kc.add_axis(d,y2)
        with self.assertRaisesRegex(ValueError,'Multiple y axes'):
            kc.add_series(d,type='line',x=source.columns.x,y=source.columns.y)
        d=kc.add_pane(d,p,x_axes=[x],y_axes=[y,y2])
        with self.assertRaisesRegex(ValueError,'Ambiguous y axis'):
            kc.add_series(d,type='line',x=source.columns.x,y=source.columns.y)
        d=kc.add_pane(d,p2,x_axes=[x],y_axes=[y])
        with self.assertRaisesRegex(ValueError,'Multiple panes'):
            kc.add_series(d,type='line',x=source.columns.x,y=source.columns.y)
        explicit=kc.add_series(d,type='line',x=source.columns.x,y=source.columns.y,pane=p2)
        self.assertEqual(explicit['series'][0]['pane'],'p2')
        self.assertEqual(explicit['series'][0]['yAxis'],'y')
