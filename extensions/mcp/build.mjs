// Builds dist/: the server, the chart page, and the Rust exporter as WebAssembly.
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {build} from 'vite';
import {rendererPlugins} from '../../packages/python/viewer/worker-plugin.mjs';
import {bindingGenerator} from '../../scripts/wasm-bindgen.mjs';

const here = import.meta.dirname, root = resolve(here, '../..'), dist = resolve(here, 'dist');
const {version} = JSON.parse(await readFile(resolve(here, 'package.json'), 'utf8'));
const define = {__VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': '"production"'};
await rm(dist, {recursive: true, force: true});
await mkdir(dist, {recursive: true});

const target = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : resolve(root, 'target/mcp');
execFileSync('cargo', ['build', '--locked', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', resolve(here, 'render/Cargo.toml')],
  {stdio: 'inherit', cwd: root, env: {...process.env, CARGO_TARGET_DIR: target}});
const bindings = await mkdtemp(join(tmpdir(), 'kvickchart-mcp-'));
try {
  execFileSync((await bindingGenerator()).path, ['--target', 'web', '--no-typescript', '--out-dir', bindings, '--out-name', 'render',
    resolve(target, 'wasm32-unknown-unknown/release/kvickchart_mcp_render.wasm')], {stdio: 'inherit'});
  await copyFile(join(bindings, 'render_bg.wasm'), resolve(dist, 'render.wasm'));

  const common = {configFile: false, root, logLevel: 'warn', define};
  await build({
    ...common,
    plugins: [{name: 'render-bindings', resolveId: id => id === 'virtual:kvickchart-render' ? join(bindings, 'render.js') : undefined}],
    build: {target: 'node20', ssr: resolve(here, 'src/server.ts'), outDir: dist, emptyOutDir: false, minify: false,
      rollupOptions: {output: {format: 'es', entryFileNames: 'server.mjs', banner: '#!/usr/bin/env node'}}},
    ssr: {noExternal: true},
  });
  const [{output}] = await build({
    ...common,
    plugins: await rendererPlugins(),
    build: {target: 'esnext', write: false, lib: {entry: resolve(here, 'src/app.ts'), name: 'KvickChartApp', formats: ['iife']},
      rollupOptions: {output: {inlineDynamicImports: true}}},
  });
  if (output.length !== 1) throw new Error('The chart page must be one script');
  const script = output[0].code.replace(/<(?=\/script|!--)/gi, '\\x3c');
  const html = (await readFile(resolve(here, 'src/app.html'), 'utf8')).replace('/*app*/', () => script);
  // T3 Code refuses larger pages.
  if (Buffer.byteLength(html) > 5 * 1024 * 1024) throw new Error(`The chart page is ${Buffer.byteLength(html)} bytes; apps accept at most 5 MiB`);
  await writeFile(resolve(dist, 'chart.html'), html);
  const notices = [`Atkinson Hyperlegible font\n${await readFile(resolve(root, 'packages/python-native/OFL.txt'), 'utf8')}`];
  for (const name of ['@tanstack/store', 'html-to-image']) {
    const folder = resolve(root, 'node_modules', name), info = JSON.parse(await readFile(resolve(folder, 'package.json'), 'utf8'));
    notices.push(`${name} ${info.version}\n${await readFile(resolve(folder, 'LICENSE'), 'utf8')}`);
  }
  await writeFile(resolve(dist, 'THIRD_PARTY_NOTICES.txt'), notices.join('\n\n---\n\n'));
} finally {
  await rm(bindings, {recursive: true, force: true});
}
