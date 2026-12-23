"""Misspelled options fail at the call; column names work without a schema."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import kvickchart as kc

DATA = {'time': [0., 1., 2.], 'a': [1., 4., 2.], 'b': [2., 3., 5.]}


class Typed(kc.Schema):
    time: kc.Column[float]
    a: kc.Column[float]
    b: kc.Column[float]


class BuilderOptionTests(unittest.TestCase):
    def test_misspelled_options_suggest_the_right_name(self):
        chart = kc.Chart(data=DATA)
        axis = kc.XAxisId('x')
        for message, call in (
            ("line series option 'colour'; did you mean 'color'", lambda: kc.plot([1.], colour='red')),
            ("bar series option 'corner_radus'; did you mean 'corner_radius'", lambda: chart.add_series(type='bar', x='time', y='a', corner_radus=2)),
            ("line series option 'stroke.widht'; did you mean 'width'", lambda: kc.plot([1.], stroke={'widht': 2})),
            ("scatter series option 'marker.fill.colr'; did you mean 'color'", lambda: kc.plot([1.], kind='scatter', marker={'fill': {'colr': 'red'}})),
            ("axis option 'lable'; did you mean 'label'", lambda: chart.add_axis(axis, lable='Time')),
            ("layout option 'legnd'; did you mean 'legend'", lambda: chart.with_options(layout={'legnd': False})),
            ("theme option 'grid.widht'; did you mean 'width'", lambda: kc.Chart(data=DATA, theme={'grid': {'widht': 2}})),
            ("interaction option 'zoom_wheel'", lambda: chart.with_options(interaction={'zoom_wheel': True})),
            ("line series option 'zzz'. Choose from: color, curve", lambda: kc.plot([1.], zzz=1)),
        ):
            with self.subTest(message=message), self.assertRaises(TypeError) as error:
                call()
            self.assertIn(message, str(error.exception))

    def test_option_of_another_series_type_is_rejected(self):
        with self.assertRaisesRegex(TypeError, "Unknown line series option 'inner_radius'"):
            kc.plot([1.], inner_radius=.5)

    def test_core_spelling_and_explicit_none_stay_accepted(self):
        chart = kc.plot(DATA, x='time', y='a', kind='bar', cornerRadius=2, stroke=None)
        self.assertEqual(chart.definition['series'][0]['cornerRadius'], 2)

    def test_series_type_suggestion(self):
        for call in (lambda: kc.plot([1.], kind='lines'), lambda: kc.Chart(data=DATA).add_series(type='lines', x='time', y='a')):
            with self.assertRaisesRegex(ValueError, "'lines'; did you mean 'line'"):
                call()

    def test_column_names_match_bound_references(self):
        chart = kc.Chart(data=DATA)
        named = chart.add_series(type='area', x='time', y='b', baseline_field='a')
        bound = chart.add_series(type='area', x=chart.columns.time, y=chart.columns.b, baseline_field=chart.columns.a)
        self.assertEqual(named.definition, bound.definition)
        self.assertEqual(named.set_data(DATA).definition, bound.definition)
        with self.assertRaisesRegex(ValueError, 'Missing data column: c; available: time, a, b'):
            chart.add_series(type='line', x='time', y='c')
        with self.assertRaisesRegex(TypeError, 'chart.columns'):
            kc.Chart(data=DATA, schema=Typed).add_series(type='line', x='time', y='a')

    def test_several_columns_become_labelled_series(self):
        chart = kc.plot(DATA, x='time', y=['a', 'b'], kind='line', stroke={'width': 3})
        series = chart.definition['series']
        self.assertEqual([(s['y'], s['label'], s['id'], s['stroke']['width']) for s in series],
                         [('a', 'a', 'line-1', 3), ('b', 'b', 'line-2', 3)])
        self.assertEqual({(s['xAxis'], s['yAxis'], s['pane']) for s in series}, {('x', 'y', 'main')})
        self.assertEqual(len(kc.plot(DATA, y=['a', 'b']).definition['series']), 2)
        chart._snapshot()
        with self.assertRaisesRegex(ValueError, "no column named 'c'"):
            kc.plot(DATA, x='time', y=['a', 'c'])
        with self.assertRaisesRegex(TypeError, 'label can name only one series'):
            kc.plot(DATA, x='time', y=['a', 'b'], label='Both')

    def test_html_page_is_self_contained(self):
        with TemporaryDirectory() as directory:
            page = kc.plot([1., 2.], title='<A> µ').save(Path(directory) / 'chart.html', height=300)
            text = page.read_text(encoding='utf-8')
            self.assertTrue(text.startswith('<!doctype html>'))
            self.assertIn('<title>&lt;A&gt; µ</title>', text)
            self.assertIn('min-height:332px', text)
            self.assertNotIn('<script src', text)
            with self.assertRaisesRegex(ValueError, 'fill their container'):
                kc.plot([1.]).save(page, width=500)
            with self.assertRaisesRegex(ValueError, "'chart.pdf': use a .png, .svg or .html"):
                kc.plot([1.]).save(Path(directory) / 'chart.pdf')


if __name__ == '__main__':
    unittest.main()
