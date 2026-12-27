"""Semantic adapter tests; raster integration additionally requires the native wheel."""
import base64
import importlib.util
import struct
import unittest
from unittest.mock import patch

try:
    import numpy as np
    import pandas
    HAS_ARRAYS = True
except ImportError:
    HAS_ARRAYS = False

from kvickchart.integrations.plotly import from_plotly, UnsupportedFigure


def column(figure, name):
    metadata, data = figure.snapshot()
    descriptor = next(v for v in metadata['columns'] if v['name'] == name)
    return np.frombuffer(data, '<f8', count=descriptor['length'], offset=descriptor['offset'])


@unittest.skipUnless(HAS_ARRAYS, 'install kvickchart[plotly]')
class PlotlyBridgeTests(unittest.TestCase):
    def test_scatter_styles_preserve_nan_rows_and_packed_arrays(self):
        x = np.asarray([1, 2, 3], '<f8')
        figure = from_plotly({'data': [{'mode': 'markers', 'x': {'dtype': 'f8', 'bdata': base64.b64encode(x).decode()}, 'y': [4, None, 6], 'marker': {'color': ['red', 'green', 'blue'], 'size': [2, 4, 6], 'opacity': [.2, .4, .6]}}]})
        metadata, _ = figure.snapshot()
        s = metadata['definition']['series'][0]
        np.testing.assert_array_equal(column(figure, s['x']), x)
        self.assertTrue(np.isnan(column(figure, s['y'])[1]))
        self.assertEqual([v['radius'] for v in s['pointStyles']], [1, 2, 3])
        self.assertEqual(s['pointStyles'][2]['color'], [0, 0, 1, 1])
        self.assertEqual(s['pointStyles'][2]['opacity'], .6)

    def test_connectgaps_filters_styles_with_observations(self):
        f = from_plotly({'data': [{'x': [0, 1, 2], 'y': [2, None, 4], 'mode': 'markers', 'connectgaps': True, 'marker': {'size': [2, 4, 8]}}]})
        s = f.snapshot()[0]['definition']['series'][0]
        self.assertEqual([v['radius'] for v in s['pointStyles']], [1, 4])
        np.testing.assert_array_equal(column(f, s['x']), [0, 2])

    def test_timeline_keeps_gaps_and_exact_cumulative_boundaries(self):
        traces = [{'type': 'bar', 'orientation': 'h', 'x': [n], 'y': ['T1'], 'marker': {'color': c}, 'showlegend': False} for n, c in [(2, 'green'), (3, 'red'), (1, 'green')]]
        traces.append({'type': 'bar', 'orientation': 'h', 'x': [None], 'y': [None], 'name': 'Operating', 'marker': {'color': 'green'}})
        f = from_plotly({'data': traces, 'layout': {'barmode': 'stack', 'yaxis': {'categoryarray': ['T2', 'T1']}}})
        metadata, _ = f.snapshot()
        green, red = metadata['definition']['series']
        np.testing.assert_array_equal(column(f, green['x']), [0, 5])
        np.testing.assert_array_equal(column(f, green['x2']), [2, 6])
        np.testing.assert_array_equal(column(f, red['x']), [2])
        self.assertEqual(green['label'], 'Operating')
        self.assertEqual(f.audit['timeline_intervals'], 3)
        self.assertEqual(metadata['definition']['axes'][1]['categories'], ['T2', 'T1'])

    def test_waterfall_keeps_bases_connectors_labels_and_ticks(self):
        f = from_plotly({'data': [{'type': 'bar', 'x': [0, 1], 'y': [10, 3], 'base': [0, 7], 'marker': {'color': ['blue', 'red']}, 'text': ['10', '-3'], 'textposition': 'outside'}], 'layout': {'xaxis': {'tickvals': [0, 1], 'ticktext': ['Start', 'Loss'], 'tickangle': -20}, 'shapes': [{'type': 'line', 'x0': .3, 'x1': .7, 'y0': 10, 'y1': 10}]}})
        m, _ = f.snapshot()
        np.testing.assert_array_equal(column(f, m['definition']['series'][0]['baselineField']), [0, 7])
        self.assertEqual([v['text'] for v in m['presentation']['labels']], ['10', '-3'])
        self.assertEqual(m['presentation']['lines'][0]['start']['y'], 10)
        self.assertEqual(m['definition']['axes'][0]['tickLabels'], ['Start', 'Loss'])

    def test_heatmap_discrete_stops_text_and_missing_cells(self):
        f = from_plotly({'data': [{'type': 'heatmap', 'x': ['A', 'B'], 'y': ['T1', 'T2'], 'z': [[-1, 1], [None, 10]], 'zmin': -1, 'zmax': 10, 'colorscale': [[0, 'gray'], [.09, 'gray'], [.091, 'green'], [.9, 'green'], [.91, 'red'], [1, 'red']], 'showscale': False, 'texttemplate': '%{text}', 'text': [['?', '1'], ['', '10']]}]})
        m, _ = f.snapshot()
        s = m['definition']['series'][0]
        self.assertEqual(s['colors'][-1], [1, 0, 0, 1])
        self.assertEqual(len(m['presentation']['labels']), 3)
        self.assertEqual(f.audit['source_finite_points'], 3)
        self.assertTrue(np.isnan(column(f, s['value'])[2]))

    def test_unsupported_visuals_and_malformed_styles_raise(self):
        for figure in [
            {'data': [{'type': 'pie'}]},
            {'data': [{'x': [1, 2], 'y': [3, 4], 'mode': 'markers', 'marker': {'size': [2]}}]},
            {'data': [{'x': [1], 'y': [2]}], 'layout': {'annotations': [{'text': 'arrow'}]}},
        ]:
            with self.subTest(figure=figure), self.assertRaises(UnsupportedFigure):
                from_plotly(figure)

    def test_grouped_bars_share_their_category(self):
        def bars(count, layout={}, **options):
            trace = {'type': 'bar', 'x': ['A', 'B'], 'y': [1, 2], 'text': ['1', '2'], 'textposition': 'outside', **options}
            return from_plotly({'data': [trace] * count, 'layout': layout}).snapshot()[0]
        grouped = bars(2)
        self.assertTrue(all('bandWidth' not in s for s in grouped['definition']['series']))
        np.testing.assert_allclose([v['position']['x'] for v in grouped['presentation']['labels']], [-.2, .8, .2, 1.2])
        self.assertEqual([s['bandWidth'] for s in bars(2, {'barmode': 'overlay'})['definition']['series']], [.8, .8])
        self.assertEqual(bars(1, width=.5)['definition']['series'][0]['bandWidth'], .5)
        for options in ({'width': .3}, {'offset': 0}, {'offsetgroup': 'same'}):
            with self.assertRaisesRegex(UnsupportedFigure, 'Grouped bars'):
                bars(2, **options)

    def test_values_outside_the_subset_are_unsupported_figures(self):
        points = {'x': ['A', 'B'], 'y': [1, 2]}
        for figure in [
            {'data': [{**points, 'x': ['2025-01-01', 'later']}]},
            {'data': [{**points, 'x': [1, 'B']}]},
            {'data': [{**points, 'line': {'color': 'rgb(10%, 20%, 30%)'}}]},
            {'data': [{**points, 'type': 'bar', 'width': [.5, .6]}]},
            {'data': [{**points, 'type': 'heatmap', 'z': [['a', 'b'], ['c', 'd']]}]},
            {'data': [points], 'layout': {'xaxis': {'range': ['A', 'B']}}},
        ]:
            with self.subTest(figure=figure), self.assertRaises(UnsupportedFigure):
                from_plotly(figure)

    def test_png_export_does_not_ignore_css_silently(self):
        with self.assertRaisesRegex(ValueError, 'SVG only'):
            from_plotly({'data': [{'x': [0, 1], 'y': [1, 2]}]}).to_bytes(ignore_css=True)

    @unittest.skipUnless(importlib.util.find_spec('kvickchart._kvickchart_native'), 'native wheel is not installed')
    def test_native_css_and_svg_export_without_browser_or_process(self):
        f = from_plotly({'data': [{'x': [0, 1], 'y': [1, 2], 'mode': 'markers', 'marker': {'color': ['red', 'blue'], 'size': [4, 8]}}]}, width=420, height=240, scale=2)
        with patch('subprocess.Popen', side_effect=AssertionError('native export spawned process')):
            png = f.to_bytes(css=':root{--background:#f0f0f0;--tick-size:15px}')
            self.assertEqual(struct.unpack('>II', png[16:24]), (840, 480))
            svg = f.to_bytes(format='svg', ignore_css=True)
            self.assertIn(b'#ff0000', svg)
            self.assertIn(b'#0000ff', svg)
