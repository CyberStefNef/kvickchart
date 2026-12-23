// Optional integration build; the ordinary web build never invokes this script.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {checkPythonContract, checkVersions} from './check-versions.mjs';
checkVersions();checkPythonContract();
const root=resolve(import.meta.dirname,'..');
function run(args){
 const result=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status || 1);
}
run(['node_modules/typescript/bin/tsc','-b','packages/wasm-renderer']);
run(['packages/wasm-renderer/scripts/copy-generated.mjs']);
run(['node_modules/typescript/bin/tsc','-p','packages/python/viewer/tsconfig.json']);
run(['packages/python/viewer/build.mjs']);
