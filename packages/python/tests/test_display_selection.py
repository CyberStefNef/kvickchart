"""Display discovery and first-run behavior must not take over Python execution."""
import io
import os
from array import array
from contextlib import redirect_stderr
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import kvickchart as kc
from kvickchart import _adapter


class DisplaySelectionTests(unittest.TestCase):
    def setUp(self):
        self.chart = kc.plot([1.0, 2.0, 3.0])
        # Windows finds the home folder only through the environment.
        home = TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.environment = patch.dict(os.environ, {'HOME': home.name, 'USERPROFILE': home.name}, clear=True)
        self.environment.start()
        self.native_discovery = patch('importlib.util.find_spec', return_value=None)
        self.native_discovery.start()
        self.addCleanup(self.native_discovery.stop)
        self.addCleanup(self.environment.stop)

    def test_missing_host_suggests_setup_once_and_falls_back(self):
        for marker in ({"TERM_PROGRAM": "vscode"}, {"VSCODE_PID": "123"}, {"KVICKCHART_IDE_ENDPOINT": "stale"}):
            with self.subTest(marker=marker), patch.dict(os.environ, marker), patch.object(_adapter, "_setup_suggested", False), patch.object(_adapter, "discover", return_value=None), patch.object(_adapter, "setup_message", return_value="Install the viewer"), patch("kvickchart._browser.show", return_value="browser") as browser:
                output = io.StringIO()
                with redirect_stderr(output):
                    self.assertEqual(self.chart.show(), "browser")
                    self.assertEqual(self.chart.show(), "browser")
                self.assertEqual(output.getvalue().count("Install the viewer"), 1)
                self.assertNotIn("not displayed", output.getvalue())
                self.assertEqual(browser.call_count, 2)

    def test_incompatible_host_falls_back_but_explicit_host_does_not(self):
        health = {"protocol": _adapter.CONTRACT["protocol"], "viewerApi": 999, "chartVersions": []}
        with patch.dict(os.environ, {"TERM_PROGRAM": "vscode"}), patch.object(_adapter, "_setup_suggested", True), patch.object(_adapter, "_host_health", {}), patch.object(_adapter, "discover", return_value=("endpoint", "token")), patch.object(_adapter, "_request", return_value=health), patch("kvickchart._browser.show", return_value="browser") as browser:
            self.assertEqual(self.chart.show(), "browser")
            self.assertIsNone(self.chart.show(renderer="vscode"))
            browser.assert_called_once_with(self.chart, wait=False)

    def test_installed_package_does_not_describe_an_unobtainable_companion(self):
        with patch.object(_adapter.Path, "is_file", return_value=False), patch.object(_adapter.shutil, "which", return_value=None):
            message = _adapter.setup_message()
        self.assertIn("not published yet", message)
        self.assertNotIn("Install from VSIX", message)

    def test_connected_host_skips_installation_probe(self):
        with patch.dict(os.environ, {"TERM_PROGRAM":"vscode"}), patch.object(_adapter, "discover", return_value=("endpoint", "token")), patch.object(_adapter, "show", return_value="embedded"), patch.object(_adapter.subprocess, "run") as probe:
            self.assertEqual(self.chart.show(), "embedded")
            probe.assert_not_called()

    def test_standalone_defaults_to_browser(self):
        with patch.object(_adapter, "discover", return_value=None), patch("kvickchart._browser.show", return_value="browser") as browser, patch.object(_adapter.subprocess, "run") as probe:
            self.assertEqual(self.chart.show(), "browser")
            browser.assert_called_once_with(self.chart, wait=False)
            probe.assert_not_called()

    def test_standalone_prefers_native_when_installed(self):
        with patch.dict(os.environ, {'DISPLAY':':0'}), patch('kvickchart._display._loadable', return_value=True), patch('importlib.util.find_spec', return_value=object()), patch('kvickchart._native.show', return_value='native') as native, patch('kvickchart._browser.show') as browser:
            self.assertEqual(self.chart.show(), 'native')
            native.assert_called_once_with(self.chart, wait=False)
            browser.assert_not_called()

    def test_linux_without_a_display_uses_browser_and_rejects_explicit_native(self):
        from kvickchart import _native
        with patch('sys.platform', 'linux'), patch('importlib.util.find_spec', return_value=object()), patch.object(_native, 'extension'), patch.object(_native.subprocess, 'Popen') as window, patch('kvickchart._browser.show', return_value='browser'):
            self.assertEqual(self.chart.show(), 'browser')
            with self.assertRaisesRegex(RuntimeError, 'needs a display'):
                self.chart.show(renderer='native')
            window.assert_not_called()

    def test_display_needs_a_session_and_its_client_libraries(self):
        from kvickchart import _display
        with patch('sys.platform', 'linux'), patch.object(_display, '_loadable', side_effect=lambda names: 'libX11.so.6' in names) as probe:
            self.assertFalse(_display.display_available())
            probe.assert_not_called()
            with patch.dict(os.environ, {'WAYLAND_DISPLAY': 'wayland-0'}):
                self.assertFalse(_display.display_available())
                with patch.dict(os.environ, {'DISPLAY': ':0'}):
                    self.assertTrue(_display.display_available())
        self.assertFalse(_display._loadable(('libkvickchart-missing.so.0',)))

    def test_coding_agents_get_an_image_file(self):
        from kvickchart import _file_display
        for marker in ({'AI_AGENT': 'some-agent'}, {'CLAUDECODE': '1', 'TERM_PROGRAM': 'vscode'}, {'CODEX_THREAD_ID': 'id', 'DISPLAY': ':0'}):
            with self.subTest(marker=marker), TemporaryDirectory() as directory, patch.dict(os.environ, marker), patch('importlib.util.find_spec', return_value=object()), patch.object(_file_display, '_directory', Path(directory)), patch.object(kc.Chart, 'to_bytes', return_value=b'png') as render:
                chart = self.chart.with_options(title='Net revenue / 2026')
                output = io.StringIO()
                with redirect_stderr(output):
                    first, second = chart.show(), chart.show(css='.kvick-legend{gap:4px}')
                self.assertEqual([first.path.name, second.path.name], ['net-revenue-2026.png', 'net-revenue-2026-2.png'])
                self.assertIn(str(first.path), output.getvalue())
                self.assertEqual(render.call_args.kwargs['css'], '.kvick-legend{gap:4px}')
                first.close()
                self.assertTrue(first.path.is_file())

    def test_explicit_display_choice_wins_over_agent_detection(self):
        with patch.dict(os.environ, {'AI_AGENT': 'some-agent'}), patch('kvickchart._browser.show', return_value='browser'):
            self.assertEqual(self.chart.show(renderer='browser'), 'browser')
            with patch.dict(os.environ, {'KVICKCHART_DISPLAY': 'browser'}):
                self.assertEqual(self.chart.show(), 'browser')
            # Without the extension there is no image to save.
            self.assertEqual(self.chart.show(), 'browser')

    def test_version_matches_the_distribution_contract(self):
        self.assertEqual(kc.__version__, _adapter.CONTRACT['pythonVersion'])

    def test_column_and_color_errors_name_the_choices(self):
        with self.assertRaisesRegex(ValueError, "no column named 'vlaue'; available: time, value"):
            kc.plot({'time':[1.], 'value':[2.]}, x='time', y='vlaue')
        with self.assertRaisesRegex(ValueError, "pass y='column name'; available: value"):
            kc.plot({'value':[2.]})
        with self.assertRaisesRegex(ValueError, "Unknown color 'blurple'"):
            kc.plot([1.], color='blurple')

    def test_explicit_native_bypasses_ide_discovery(self):
        with patch.dict(os.environ, {'TERM_PROGRAM':'vscode'}), patch.object(_adapter, 'discover') as discover, patch('kvickchart._native.show', return_value='native') as native:
            self.assertEqual(self.chart.show(renderer='native'), 'native')
            discover.assert_not_called()
            native.assert_called_once_with(self.chart, wait=False)

    def test_other_editors_ignore_an_open_vscode_workspace(self):
        for marker in ({}, {"NVIM":"/tmp/nvim.sock"}, {"PYCHARM_HOSTED":"1"}, {"TERMINAL_EMULATOR":"JetBrains-JediTerm"}):
            with self.subTest(marker=marker), patch.dict(os.environ, marker), patch.object(_adapter,"discover",return_value=("endpoint","token")) as discover, patch("kvickchart._browser.show",return_value="browser") as browser:
                self.assertEqual(self.chart.show(),"browser")
                discover.assert_not_called()
                browser.assert_called_once_with(self.chart,wait=False)

    def test_explicit_browser_bypasses_vscode_discovery(self):
        with patch.dict(os.environ,{"TERM_PROGRAM":"vscode"}), patch.object(_adapter,"discover") as discover, patch("kvickchart._browser.show",return_value="browser"):
            self.assertEqual(self.chart.show(renderer="browser"),"browser")
            discover.assert_not_called()

    def test_unknown_renderer_is_rejected(self):
        with self.assertRaises(ValueError):
            self.chart.show(renderer="unknown")

    def test_install_hint_quotes_local_vsix_path(self):
        with TemporaryDirectory(prefix="kc setup with spaces ") as directory:
            vsix = Path(directory) / "viewer.vsix"
            vsix.touch()
            with patch.dict(os.environ, {"KVICKCHART_VSIX": str(vsix)}), patch.object(_adapter.shutil, "which", return_value="/test/code"), patch.object(_adapter.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout="ms-python.python\n")) as probe:
                message = _adapter.setup_message()
                self.assertIn("not installed", message)
                self.assertIn("--install-extension", message)
                self.assertIn(str(vsix.resolve()), message)
                probe.assert_called_once_with(["/test/code", "--list-extensions"], capture_output=True, text=True, timeout=3, check=False)

    def test_installed_adapter_gets_reload_hint(self):
        with patch.object(_adapter.shutil, "which", return_value="/test/code"), patch.object(_adapter.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout="kvickchart.kvickchart-viewer\n")):
            self.assertIn("reload the VS Code window", _adapter.setup_message())

    def test_missing_cli_and_timeout_do_not_claim_missing_installation(self):
        with patch.object(_adapter.shutil, "which", return_value=None), patch.object(_adapter.subprocess, "run") as probe:
            self.assertIn("installation could not be checked", _adapter.setup_message())
            probe.assert_not_called()
        with patch.object(_adapter.shutil, "which", return_value="code"), patch.object(_adapter.subprocess, "run", side_effect=subprocess.TimeoutExpired("code", 3)):
            self.assertIn("installation could not be checked", _adapter.setup_message())

    def test_numeric_buffers_and_chart_ids(self):
        values = array("d", [1, 2, 3, 4])
        chart = kc.plot(values)
        self.assertIs(chart.data["y"].obj, values)
        self.assertNotEqual(chart._figure_id, kc.plot(values)._figure_id)
        self.assertEqual(list(kc.plot(memoryview(values)[::2]).data["y"]), [1, 3])
        for invalid in ([[1, 2], [3, 4]],):
            with self.assertRaises((TypeError, ValueError)):
                kc.plot(invalid)


if __name__ == "__main__":
    unittest.main()
