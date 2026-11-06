"""Capability selection must preserve notebooks started from editor terminals."""
import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import kvickchart as kc
from kvickchart._frontend import supports_inline_html


class FrontendSelectionTests(unittest.TestCase):
    def setUp(self):
        self.native_discovery=patch('importlib.util.find_spec',return_value=None)
        self.native_discovery.start();self.addCleanup(self.native_discovery.stop)

    def test_spyder_kernel_uses_browser_without_requiring_user_configuration(self):
        shell = type('SpyderShell', (), {'__module__':'spyder_kernels.console.shell', 'kernel':object()})()
        with patch.dict('sys.modules', {'IPython':SimpleNamespace(get_ipython=lambda:shell)}), patch.dict(os.environ, {}, clear=True), patch('kvickchart._browser.show', return_value='browser'):
            self.assertEqual(kc.plot([1.,2.]).show(), 'browser')

    def test_zed_parent_and_nearer_notebook_server(self):
        # Keep the base-package tests independent of optional kernel dependencies.
        psutil=SimpleNamespace(Process=None,Error=PermissionError,AccessDenied=PermissionError)
        shell = SimpleNamespace(kernel=object())
        zed = SimpleNamespace(name=lambda:'zed', cmdline=lambda:['/usr/bin/zed'])
        lab = SimpleNamespace(name=lambda:'python', cmdline=lambda:['python','-m','jupyterlab'])
        with patch.dict('sys.modules',{'psutil':psutil}), patch.object(psutil, 'Process') as process:
            process.return_value.parents.return_value = [zed]
            self.assertFalse(supports_inline_html(shell))
            process.return_value.parents.return_value = [lab, zed]
            self.assertTrue(supports_inline_html(shell))
            process.return_value.parents.side_effect = psutil.AccessDenied()
            self.assertTrue(supports_inline_html(shell))

    def test_fork_setup_does_not_inspect_another_editors_cli(self):
        from kvickchart import _adapter
        import subprocess
        for host, cli in (('Cursor','cursor'),('VSCodium','codium'),('Positron','positron'),('Windsurf','windsurf'),('Devin Desktop','devin-desktop')):
            with self.subTest(host=host), patch.dict(os.environ, {'KVICKCHART_IDE_NAME':host}, clear=True), patch.object(_adapter.shutil,'which',return_value='/editor/'+cli) as find, patch.object(_adapter.subprocess,'run',return_value=subprocess.CompletedProcess([],0,stdout='')) as run:
                self.assertIn(host, _adapter.setup_message())
                find.assert_called_once_with(cli)
                self.assertEqual(run.call_args.args[0][0], '/editor/'+cli)

    def test_unknown_host_does_not_guess_a_cli(self):
        from kvickchart import _adapter
        with patch.dict(os.environ, {'KVICKCHART_IDE_NAME':'Other Editor'}, clear=True), patch.object(_adapter.shutil,'which') as find:
            self.assertIn('Other Editor', _adapter.setup_message())
            find.assert_not_called()
