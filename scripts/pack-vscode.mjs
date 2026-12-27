// VS Code Marketplace artifact only; never included in the Python distribution.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const out=resolve(root,'dist/extensions'),source=resolve(root,'extensions/vscode');
mkdirSync(out,{recursive:true});
const {version}=JSON.parse(readFileSync(resolve(source,'package.json'),'utf8'));
execFileSync('pnpm',['dlx','@vscode/vsce@4.1.1','package','--no-dependencies','--out',resolve(out,`kvickchart-viewer-${version}.vsix`)],{cwd:source,stdio:'inherit'});
