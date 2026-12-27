"""Real service lifecycle, including wait=True after the launcher hands off."""
import os
import subprocess
import sys
import threading
import unittest
from urllib.request import Request, urlopen
from unittest.mock import patch

import kvickchart as kc
from kvickchart import _browser


class BrowserServiceTests(unittest.TestCase):
    def test_handle_closes_the_actual_service_after_launcher_exit(self):
        view = _browser.show(kc.plot([1.,2.,3.]), open_browser=False)
        try:
            if os.name == 'posix':
                self.assertNotEqual(view.pid, view.process.pid)
                self.assertEqual(view.process.poll(), 0)
            with urlopen(view.url+'status',timeout=5) as response:
                self.assertEqual(response.status, 200)
            with patch.dict(os.environ,{'http_proxy':'http://127.0.0.1:9','HTTP_PROXY':'http://127.0.0.1:9','no_proxy':'','NO_PROXY':''}), patch('urllib.request._opener',None):
                view.close()
                view.wait()
            with self.assertRaises(OSError):
                urlopen(view.url+'status',timeout=2)
        finally:
            view.close()
        view.close()

    def test_viewer_that_ends_too_early_gives_a_readable_error(self):
        for code in ('', 'import sys; sys.stdin.read()'):
            with self.subTest(code), patch.object(_browser, '_viewer_command', return_value=[sys.executable, '-c', code]):
                with self.assertRaisesRegex(RuntimeError, 'viewer failed before its readiness'):
                    _browser.show(kc.plot([1.,2.,3.]), open_browser=False)

    def test_service_starts_without_a_dns_lookup(self):
        with patch('socket.getfqdn', side_effect=AssertionError('looked up a DNS name')):
            _browser._Server(('127.0.0.1', 0), None).server_close()

    def test_wait_true_blocks_until_view_is_closed(self):
        code = '''import webbrowser
import kvickchart as kc
webbrowser.open=lambda url: print(url,flush=True) or True
view=kc.plot([1.,2.,3.]).show(renderer='browser',wait=True)
print('CLOSED',flush=True)
'''
        process = subprocess.Popen([sys.executable,'-c',code], stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, text=True)
        lines = []
        ready = threading.Event()
        def read():
            lines.append(process.stdout.readline().strip())
            ready.set()
        threading.Thread(target=read,daemon=True).start()
        url = None
        try:
            self.assertTrue(ready.wait(20), 'Service failed to acknowledge readiness')
            url = lines[0]
            self.assertTrue(url.startswith('http://127.0.0.1:'))
            self.assertIsNone(process.poll(), 'wait=True returned before closing the view')
            with urlopen(Request(url+'close',data=b'',method='POST'),timeout=5):
                pass
            out, err = process.communicate(timeout=10)
            self.assertEqual(process.returncode,0,err)
            self.assertIn('CLOSED',out)
        finally:
            if url:
                try:
                    urlopen(Request(url+'close',data=b'',method='POST'),timeout=2).close()
                except OSError:
                    pass
            if process.poll() is None:
                process.kill()
                process.wait()
