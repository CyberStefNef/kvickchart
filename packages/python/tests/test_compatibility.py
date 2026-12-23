"""Reject mismatched viewers before encoding data; keep capabilities on loopback."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading
import unittest
from urllib.error import HTTPError
from unittest.mock import patch
import kvickchart as kc
from kvickchart import _adapter
from kvickchart._compat import CONTRACT, compatible

HEALTH={'protocol':CONTRACT['protocol'],'viewerApi':CONTRACT['viewerApi'],'chartVersions':[CONTRACT['chartVersion']]}


class CompatibilityTests(unittest.TestCase):
    def test_supported_host_and_transport(self):
        self.assertTrue(compatible(HEALTH))
        self.assertFalse(compatible(HEALTH,transport='html'))
        self.assertTrue(compatible({**HEALTH,'transport':'html'},transport='html'))

    def test_unknown_missing_and_malformed_contracts_do_not_receive_chart_data(self):
        chart=kc.plot([1.,2.])
        for health in (None,[],{}, {**HEALTH,'protocol':2}, {**HEALTH,'viewerApi':99},
                       {**HEALTH,'viewerApi':True}, {**HEALTH,'viewerApi':'1'},
                       {**HEALTH,'chartVersions':None}, {**HEALTH,'chartVersions':[999]}):
            with self.subTest(health=health):
                self.assertFalse(compatible(health))
                # The health response is obtained through the real show path;
                # no snapshot/upload is allowed for an incompatible viewer.
                with patch.object(_adapter,'_host_health',{}), patch.object(_adapter,'_request',return_value=health) as request, patch.object(_adapter,'suggest_setup') as hint, patch.object(chart,'_snapshot') as snapshot:
                    self.assertIsNone(_adapter.show(chart,('http://127.0.0.1:1234','token')))
                    snapshot.assert_not_called()
                    hint.assert_called_once_with(upgrade=True,fallback=False)
                    self.assertEqual(request.call_count,1)

    def test_redirect_does_not_forward_capability_to_another_service(self):
        received=[]
        class Destination(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                received.append(self.headers.get('Authorization'))
                self.send_response(200);self.end_headers();self.wfile.write(b'{}')
        destination=ThreadingHTTPServer(('127.0.0.1',0),Destination)
        class Redirect(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                self.send_response(302)
                self.send_header('Location',f'http://127.0.0.1:{destination.server_port}/health')
                self.end_headers()
        source=ThreadingHTTPServer(('127.0.0.1',0),Redirect)
        threads=[threading.Thread(target=server.serve_forever,daemon=True) for server in (source,destination)]
        for thread in threads:thread.start()
        try:
            with self.assertRaises(HTTPError) as error:
                _adapter._request((f'http://127.0.0.1:{source.server_port}','private-capability'),'/health')
            self.assertEqual(error.exception.code,302)
            self.assertEqual(received,[])
        finally:
            for server in (source,destination):server.shutdown();server.server_close()
            for thread in threads:thread.join(timeout=2)
