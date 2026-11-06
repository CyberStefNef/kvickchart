// Optional integration metadata only; never invoked by the web release pipeline.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(import.meta.dirname,'..');
const read=path=>readFileSync(resolve(root,path),'utf8');
export const compatibility=JSON.parse(read('packages/python/src/kvickchart/_compatibility.json'));
export function checkPythonRelease(){
 const versions={
  python:read('packages/python/pyproject.toml').match(/^version = "([^"]+)"/m)?.[1],
  viewer:JSON.parse(read('packages/python/package.json')).version,
 };
 for(const [name,actual] of Object.entries(versions)){
  const expected=name==='python'?compatibility.pythonVersion:compatibility.adapterVersion;
  if(actual!==expected)throw new Error(`${name} version ${actual} differs from the Python integration contract ${expected}`);
 }
 for(const key of ['protocol','chartVersion','viewerApi','nativeApi'])if(!Number.isSafeInteger(compatibility[key])||compatibility[key]<1)throw new Error(`Invalid ${key}`);
 const nativeCargo=read('packages/python-native/Cargo.toml').match(/^version = "([^"]+)"/m)?.[1];
 if(nativeCargo?.replace('-alpha.','a')!==compatibility.pythonVersion)throw new Error('Native Cargo/Python versions differ');
 const nativeApi=Number(read('packages/python-native/src/lib.rs').match(/m\.add\("API_VERSION", (\d+)\)/)?.[1]);
 const requiredApi=Number(read('packages/python/src/kvickchart/_native.py').match(/['"]API_VERSION['"], None\) != (\d+)/)?.[1]);
 if(nativeApi!==compatibility.nativeApi || requiredApi!==nativeApi)throw new Error('Native extension/Python API versions differ');
 return versions;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log('Python integration versions:',checkPythonRelease());
