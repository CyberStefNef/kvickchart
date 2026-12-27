import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve,delimiter} from 'node:path';
import {checkPythonContract, checkVersions} from './check-versions.mjs';
checkVersions();checkPythonContract();
const root=resolve(import.meta.dirname,'..');
const examplePython=resolve(root,'examples/python/.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const selected=process.env.KVICKCHART_PYTHON || (existsSync(examplePython)?examplePython:process.platform==='win32'?'python':'python3');
const python=/[\\/]/.test(selected)?resolve(root,selected):selected;
const env={...process.env,KVICKCHART_PYTHON:python,PYTHONPATH:[resolve(root,'packages/python/src'),process.env.PYTHONPATH].filter(Boolean).join(delimiter)};
for(const [command,args] of [[python,['-m','unittest','discover','-s','packages/python/tests','-p','test_*.py']],[process.execPath,['extensions/vscode/tests/check-protocol.mjs']],[process.execPath,['packages/python/tests/check-definition-parity.mjs']],[python,['packages/python/tests/check_typing.py']],[python,['tests/replay/extract_trace_test.py']]]){
 const result=spawnSync(command,args,{cwd:root,env,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status || 1);
}
