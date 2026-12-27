"""Every output format accepts and rejects the same charts."""
import ast
from datetime import datetime, time
import io
from importlib.util import find_spec
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import kvickchart as kc
from kvickchart import _adapter, _native


class Record(kc.Schema):
    time: kc.Column[datetime]
    label: kc.Column[str]
    value: kc.Column[float]


def fixed(domain):
    return {'axis_domains': {'x': {'source': 'fixed', 'domain': domain}}}


class ValidationTests(unittest.TestCase):
    def test_every_format_rejects_charts_that_cannot_render(self):
        with TemporaryDirectory() as directory:
            for message, chart in (
                ("Column 'y' contains infinite values", kc.plot([1., float('inf')])),
                ("stroke dash cannot be 'dashed'; did you mean 'dash'", kc.plot([1.], stroke={'dash': 'dashed'})),
                ('opacity must be between 0 and 1', kc.plot([1.], opacity=7)),
                ('stroke width must be finite and positive', kc.plot([1.], stroke={'width': -1})),
                ('stackMode requires stack', kc.plot([1.], kind='bar', stack_mode='percent')),
                ('margin left must be between 0 and 500', kc.plot([1.]).with_options(layout={'margin': {'left': 900}})),
                ('timeZone does not apply to a number axis', kc.Chart(data={'x': [1.]}, definition={
                    'axes': [{'id': 'x', 'dimension': 'x', 'format': {'timeZone': 'UTC'}}, {'id': 'y', 'dimension': 'y'}],
                    'panes': [{'id': 'main', 'xAxes': ['x'], 'yAxes': ['y']}],
                    'series': [{'id': 's', 'type': 'line', 'x': 'x', 'y': 'x', 'xAxis': 'x', 'yAxis': 'y', 'pane': 'main'}]})),
            ):
                for suffix in ('html', 'png', 'svg'):
                    path = Path(directory) / f'chart.{suffix}'
                    with self.subTest(message=message, suffix=suffix), self.assertRaisesRegex(ValueError, message):
                        chart.save(path)
                    self.assertFalse(path.exists())

    def test_interactive_charts_need_every_position(self):
        chart = kc.plot([1., None, 3.], [1., 2., 3.])
        chart._snapshot()
        with self.assertRaisesRegex(ValueError, "Column 'x' has missing x values"):
            chart._payload()
        kc.plot(['a', None, 'c'], [1., None, 3.])._payload()

    def test_none_options_mean_the_default(self):
        self.assertNotIn('opacity', kc.plot([1.], opacity=None).definition['series'][0])

    def test_initial_state_accepts_snake_case_and_reports_typos(self):
        state = {**fixed([0, 1]), 'series_visibility': {'line-1': False},
                 'selection': {'series': [], 'intervals': [{'id': 'a', 'axis_id': 'x', 'domain': [0, 1], 'kind': 'interval'}]}}
        chart = kc.plot([1., 2.]).with_options(initial_state=state)
        self.assertEqual(chart.initial_state, {
            'axisDomains': {'x': {'source': 'fixed', 'domain': [0, 1]}}, 'seriesVisibility': {'line-1': False},
            'selection': {'series': [], 'intervals': [{'id': 'a', 'axisId': 'x', 'domain': [0, 1], 'kind': 'interval'}]}})
        self.assertEqual(chart.with_options(initial_state=chart.initial_state).initial_state, chart.initial_state)
        chart._snapshot()
        with self.assertRaisesRegex(TypeError, "option 'axis_domans'; did you mean 'axis_domains'"):
            kc.Chart(data={'x': [1.]}, initial_state={'axis_domans': {}})
        with self.assertRaisesRegex(ValueError, "needs source 'data' or 'fixed'"):
            chart.with_options(initial_state={'axis_domains': {'x': [0, 1]}})
        for state, message in ((fixed([1, 0]), 'finite increasing'), ({'series_visibility': {'line-2': False}}, "missing series 'line-2'; did you mean 'line-1'")):
            with self.assertRaisesRegex(ValueError, message):
                chart.with_options(initial_state=state)._snapshot()

    def test_typed_charts_accept_refreshes_without_values(self):
        data = {'time': [datetime(2025, 1, 1)], 'label': ['a'], 'value': [1.]}
        for name, kind in (('time', 'time'), ('label', 'category')):
            chart = kc.Chart(data=data, schema=Record)
            chart = chart.add_series(type='bar', x=getattr(chart.columns, name), y=chart.columns.value)
            for values in ([], [None, None]):
                refreshed = chart.set_data(dict.fromkeys(data, values))
                axis = refreshed._snapshot()[0]['definition']['axes'][0]
                self.assertEqual(axis['type'], kind)
                self.assertNotEqual(axis.get('categories'), [])
            with self.assertRaisesRegex(TypeError, 'schema expects'):
                chart.set_data({**data, name: [1.]})

    def test_only_plotted_columns_need_usable_names(self):
        data = {'x': [1.], 'y': [2.], 'constructor': [3.], '': [4.], None: [5.]}
        kc.plot(data, x='x', y='y')._snapshot()
        for name in ('constructor', ''):
            with self.assertRaisesRegex(ValueError, f'cannot use a column named {name!r}'):
                kc.plot(data, x='x', y=name)

    def test_column_lookup_and_reusable_rows(self):
        chart = kc.Chart(data={'numeric': [1.], 'temporal': [2.], 'categorical': [3.]})
        for name in ('numeric', 'temporal', 'categorical'):
            self.assertEqual(chart.columns[name].name, name)
        self.assertEqual(chart.columns.numeric('numeric').name, 'numeric')
        rows = kc.plot([{'x': 1, 'y': 2}, {'x': 2}], x='x', y='y').data['y']
        self.assertEqual((list(rows), list(rows), rows[1:]), ([2, None], [2, None], [None]))

    def test_clear_errors_for_labels_and_times_of_day(self):
        labels = [f'a rather long label {index}' for index in range(40_000)]
        with self.assertRaisesRegex(ValueError, "axis 'x' has 40,000 distinct text labels"):
            kc.plot(labels, [1.] * len(labels))._snapshot()
        with self.assertRaisesRegex(TypeError, 'datetime.time values have no date'):
            kc.plot([time(12)], [1.])

    @unittest.skipUnless(find_spec('numpy') and find_spec('pandas'), 'optional pandas integration')
    def test_numpy_integers_and_numbered_columns(self):
        import numpy as np
        import pandas as pd
        self.assertEqual(kc.plot([1.], height=np.int64(300)).with_options(height=np.int32(400)).height, 400)
        self.assertEqual(_native.size(kc.plot([1.]), np.int64(300), np.int64(200), 1), (300, 200))
        with self.assertRaisesRegex(ValueError, 'height must be an integer'):
            kc.plot([1.], height=True)
        frame = pd.DataFrame(np.ones((2, 3)))
        self.assertEqual(kc.plot(frame, y=0).definition['series'][0]['y'], '0')
        self.assertEqual([s['y'] for s in kc.plot(frame, x=0, y=[1, 2]).definition['series']], ['1', '2'])

    def test_unfinished_color_functions_are_rejected(self):
        for color in ('rgb(1,2,33', 'rgba(1,2,3,0.55'):
            with self.subTest(color=color), self.assertRaises(ValueError):
                kc.color(color)

    def test_companion_reason_reaches_the_caller(self):
        error = HTTPError('http://127.0.0.1:1', 413, 'Too large', {}, io.BytesIO(json.dumps({'error': 'Figure exceeds protocol limit'}).encode()))
        with patch.object(_adapter._LOCAL_HTTP, 'open', side_effect=error), self.assertRaisesRegex(RuntimeError, 'Figure exceeds protocol limit'):
            _adapter._request(('http://127.0.0.1:1', 'token'), '/figures')

    def test_window_process_uses_the_import_path_of_its_parent(self):
        with TemporaryDirectory() as directory:
            Path(directory, 'json.py').write_text('raise SystemExit("ran a local json.py")')
            package = str(Path(kc.__file__).resolve().parents[1])
            with patch.object(sys, 'path', ['', 'only in the parent é', *sys.path]):
                command, path = _native._window_command()
            self.assertIn('only in the parent é', ast.literal_eval(path.decode()))
            environment = {key: value for key, value in os.environ.items() if key != 'PYTHONPATH'}
            result = subprocess.run([*command, '400', '300'], input=path + b'short', cwd=directory, env=environment, capture_output=True, timeout=60)
            self.assertIn(b'Truncated native window snapshot', result.stderr)
            self.assertIn(package, ast.literal_eval(path.decode()))
        with patch.object(sys, 'frozen', True, create=True), self.assertRaisesRegex(RuntimeError, 'chart.save'):
            _native._window_command()

    def test_stub_names_exist_at_runtime(self):
        for module, name in ((kc, '__init__'), (kc._fields, '_fields'), (kc.native, 'native')):
            tree = ast.parse(Path(kc.__file__).with_name(f'{name}.pyi').read_text(encoding='utf-8'))
            names = set()
            for node in tree.body:
                if isinstance(node, (ast.ClassDef, ast.FunctionDef)):
                    names.add(node.name)
                elif isinstance(node, ast.ImportFrom):
                    names.update(alias.asname for alias in node.names if alias.asname)
                elif isinstance(node, (ast.Assign, ast.AnnAssign)):
                    names.update(target.id for target in getattr(node, 'targets', [getattr(node, 'target', None)]) if isinstance(target, ast.Name))
            public = {name for name in names if not name.startswith('_')}
            self.assertEqual({name for name in public if not hasattr(module, name)}, set())
            if module is kc:
                self.assertEqual(set(kc.__all__) - public, set())


if __name__ == '__main__':
    unittest.main()
