"""One discovery policy for both companions: owner, nearest folder, ambiguity."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from kvickchart import _adapter, _jetbrains
from kvickchart._compat import CONTRACT


class DiscoveryTests(unittest.TestCase):
    def test_project_selection_for_both_companions(self):
        for host,prefix,discover in [('vscode','KVICKCHART_IDE',_adapter.discover),('jetbrains','KVICKCHART_JETBRAINS',_jetbrains.discover)]:
            with self.subTest(host=host),TemporaryDirectory() as directory:
                home=Path(directory);project=home/'project';cwd=project/'nested'
                cwd.mkdir(parents=True)
                registry=home/'.kvickchart'/host;registry.mkdir(parents=True)
                def record(name,folder,port):
                    (registry/name).write_text(json.dumps({'protocol':1,'workspaces':[str(folder)],'endpoint':f'http://127.0.0.1:{port}','token':'token'}))
                record('parent.json',home,10);record('project.json',project,11)
                (registry/'malformed.json').write_text(json.dumps({'protocol':1,'workspaces':'/'}))
                health={'protocol':CONTRACT['protocol'],'viewerApi':CONTRACT['viewerApi'],'chartVersions':[CONTRACT['chartVersion']],'transport':'html'}
                with patch.dict(os.environ,{},clear=True),patch.object(Path,'home',return_value=home),patch.object(Path,'cwd',return_value=cwd),patch.object(_adapter,'_request',return_value=health):
                    self.assertEqual(discover(),('http://127.0.0.1:11','token'))
                    record('other-window.json',project,12)
                    with self.assertRaisesRegex(RuntimeError,'Multiple'):discover()
                    with patch.dict(os.environ,{prefix+'_ENDPOINT':'http://127.0.0.1:99',prefix+'_TOKEN':'explicit'}):
                        self.assertEqual(discover(),('http://127.0.0.1:99','explicit'))
                    if host=='jetbrains':
                        for incompatible in ({'protocol':1}, {**health,'transport':'binary'}, {**health,'viewerApi':999}):
                            with patch.object(_adapter,'_request',return_value=incompatible):self.assertIsNone(discover())
