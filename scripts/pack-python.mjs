// Local artifacts only. Python and Marketplace publishing remain separate decisions.
import {spawnSync} from 'node:child_process';
import {mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const output=resolve(root,'dist/python');
mkdirSync(output,{recursive:true});
function run(command,args,cwd=root){
 const result=spawnSync(command,args,{cwd,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status || 1);
}
run(process.execPath,['scripts/build-python.mjs']);
const examplePython=resolve(root,'examples/python/.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const python=process.env.KVICKCHART_PYTHON || (existsSync(examplePython)?examplePython:process.platform==='win32'?'python':'python3');
run(python,['-m','build','--outdir',output,'packages/python']);
