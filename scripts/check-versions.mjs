// Everything KvickChart ships shares the version in package.json. Release Please raises
// it in every place at once; new places belong here and in release-please-config.json.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(import.meta.dirname,'..');
const read=path=>readFileSync(resolve(root,path),'utf8');
const json=path=>JSON.parse(read(path));
export const compatibility=json('packages/python/src/kvickchart/_compatibility.json');
/** Returns the shared version, or throws with every place that differs. */
export function checkVersions(){
 const {version}=json('package.json');
 const lock=json('package-lock.json');
 const found={
  'package-lock.json':lock.version,
  'pyproject.toml':read('packages/python/pyproject.toml').match(/^version = "([^"]+)"/m)?.[1],
  '_compatibility.json pythonVersion':compatibility.pythonVersion,
  '_compatibility.json adapterVersion':compatibility.adapterVersion,
  'python-native/Cargo.toml':read('packages/python-native/Cargo.toml').match(/^version = "([^"]+)"/m)?.[1],
  'python-native/Cargo.lock':read('packages/python-native/Cargo.lock').match(/^name = "kvickchart-python-native"\nversion = "([^"]+)"/m)?.[1],
  'mcp/package.json':json('extensions/mcp/package.json').version,
  'mcp/manifest.json':json('extensions/mcp/manifest.json').version,
  'vscode/package.json':json('extensions/vscode/package.json').version,
  'jetbrains/plugin.xml':read('extensions/jetbrains/plugin.xml').match(/<version>([^<]+)<\/version>/)?.[1],
 };
 for(const name of ['core','wasm-renderer','react','python']){
  for(const [file,pkg] of [[`${name}/package.json`,json(`packages/${name}/package.json`)],[`package-lock.json ${name}`,lock.packages[`packages/${name}`]]]){
   found[file]=pkg.version;
   if(name!=='python')for(const [dependency,required] of Object.entries(pkg.dependencies??{}))
    if(dependency.startsWith('@kvickchart/'))found[`${file} ${dependency}`]=required;
  }
 }
 const different=Object.entries(found).filter(([,actual])=>actual!==version).map(([place,actual])=>`${place}: ${actual}`);
 if(different.length)throw new Error(`Every version must be ${version}, as in package.json. Different:\n${different.join('\n')}`);
 return version;
}
/** The Python API, its native extension and the viewers agree on how they talk to each other. */
export function checkPythonContract(){
 for(const key of ['protocol','chartVersion','viewerApi','nativeApi'])if(!Number.isSafeInteger(compatibility[key])||compatibility[key]<1)throw new Error(`Invalid ${key}`);
 const nativeApi=Number(read('packages/python-native/src/lib.rs').match(/m\.add\("API_VERSION", (\d+)\)/)?.[1]);
 const requiredApi=Number(read('packages/python/src/kvickchart/_native.py').match(/['"]API_VERSION['"], None\) != (\d+)/)?.[1]);
 if(nativeApi!==compatibility.nativeApi || requiredApi!==nativeApi)throw new Error('Native extension/Python API versions differ');
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 checkPythonContract();
 console.log('Every part of KvickChart is version',checkVersions());
}
