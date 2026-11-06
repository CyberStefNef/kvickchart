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
        self.environment = patch.dict(os.environ, {}, clear=True)
        self.environment.start()
        self.native_discovery = patch('importlib.util.find_spec', return_value=None)
        self.native_discovery.start()
        self.addCleanup(self.native_discovery.stop)
        self.addCleanup(self.environment.stop)

    def test_missing_host_suggests_setup_once_and_keeps_running(self):
        for marker in ({"TERM_PROGRAM": "vscode"}, {"VSCODE_PID": "123"}, {"KVICKCHART_IDE_ENDPOINT": "stale"}):
            with self.subTest(marker=marker), patch.dict(os.environ, marker), patch.object(_adapter, "_setup_suggested", False), patch.object(_adapter, "discover", return_value=None), patch.object(_adapter, "setup_message", return_value="Install the viewer"), patch("kvickchart._browser.show") as browser:
                output = io.StringIO()
                with redirect_stderr(output):
                    self.assertIsNone(self.chart.show())
                    self.assertIsNone(self.chart.show())
                self.assertEqual(output.getvalue().count("Install the viewer"), 1)
                browser.assert_not_called()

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
        with patch('importlib.util.find_spec', return_value=object()), patch('kvickchart._native.show', return_value='native') as native, patch('kvickchart._browser.show') as browser:
            self.assertEqual(self.chart.show(), 'native')
            native.assert_called_once_with(self.chart, wait=False)
            browser.assert_not_called()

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
                self.assertIn(str(vsix), message)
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
