"""Capability checks keep the optional embedded host separate from chart semantics."""
import os
import json
import unittest
from unittest.mock import patch
import kvickchart as kc
from kvickchart import _jetbrains


class JetBrainsTests(unittest.TestCase):
    def setUp(self):
        self.native_discovery=patch('importlib.util.find_spec',return_value=None)
        self.native_discovery.start();self.addCleanup(self.native_discovery.stop)
        self.chart=kc.plot([1.,3.,2.])
        self.environment=patch.dict(os.environ,{},clear=True)
        self.environment.start();self.addCleanup(self.environment.stop)

    def test_auto_prefers_owning_pycharm_companion(self):
        with patch.dict(os.environ,{'PYCHARM_HOSTED':'1'}), patch.object(_jetbrains,'discover',return_value=('http://127.0.0.1:12','token')), patch.object(_jetbrains,'show',return_value='embedded') as display, patch('kvickchart._browser.show') as browser:
            self.assertEqual(self.chart.show(),'embedded')
            display.assert_called_once_with(self.chart,('http://127.0.0.1:12','token'),wait=False)
            browser.assert_not_called()

    def test_normal_shell_never_discovers_open_pycharm(self):
        with patch.object(_jetbrains,'discover') as discover,patch('kvickchart._browser.show',return_value='browser'):
            self.assertEqual(self.chart.show(),'browser');discover.assert_not_called()

    def test_missing_auto_host_falls_back_but_explicit_host_does_not(self):
        with patch.dict(os.environ,{'PYCHARM_HOSTED':'1'}),patch.object(_jetbrains,'discover',return_value=None),patch.object(_jetbrains,'suggest_setup') as hint,patch('kvickchart._browser.show',return_value='browser') as browser:
            self.assertEqual(self.chart.show(),'browser')
            self.assertIsNone(self.chart.show(renderer='jetbrains'))
            self.assertEqual(browser.call_count,1);self.assertEqual(hint.call_count,2)

    def test_browser_override_skips_host(self):
        with patch.dict(os.environ,{'PYCHARM_HOSTED':'1'}),patch.object(_jetbrains,'discover') as discover,patch('kvickchart._browser.show',return_value='browser'):
            self.assertEqual(self.chart.show(renderer='browser'),'browser');discover.assert_not_called()

    def test_html_transport_and_close_keep_identity(self):
        connection=('http://127.0.0.1:12','secret')
        with patch.object(self.chart.__class__,'_repr_html_',return_value='<div>chart</div>'),patch.object(_jetbrains,'_request',return_value={'id':self.chart._figure_id,'shown':True}) as request:
            handle=_jetbrains.show(self.chart,connection)
            document=json.loads(request.call_args.kwargs['body'])
            self.assertEqual(document['id'],self.chart._figure_id)
            self.assertIn('Content-Security-Policy',document['html'])
            self.assertIn('<div>chart</div>',document['html'])
            self.assertEqual(handle.id,self.chart._figure_id)
        with patch('kvickchart._adapter._request',return_value={}) as request:
            handle.close();request.assert_called_once_with(connection,'/figures/'+self.chart._figure_id,method='DELETE')
        with self.assertRaisesRegex(ValueError,'editor owns'):_jetbrains.show(self.chart,connection,wait=True)

if __name__=='__main__':unittest.main()
