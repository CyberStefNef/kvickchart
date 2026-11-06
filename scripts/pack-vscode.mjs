// VS Code Marketplace artifact only; never included in the Python distribution.
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const out=resolve(root,'dist/extensions');
mkdirSync(out,{recursive:true});
function run(command,args,cwd=root){
 const r=spawnSync(command,args,{cwd,stdio:'inherit'});
 if(r.error)throw r.error;
 if(r.status!==0)process.exit(r.status||1);
}
run(process.execPath,['scripts/build-python.mjs']);
run(process.execPath,['extensions/vscode/build.mjs']);
const manifest=JSON.parse(readFileSync(resolve(root,'extensions/vscode/package.json'),'utf8'));
run(process.platform==='win32'?'npx.cmd':'npx',['--yes','@vscode/vsce@4.1.0','package','--no-dependencies','--out',resolve(out,`kvickchart-viewer-${manifest.version}.vsix`)],resolve(root,'extensions/vscode'));
