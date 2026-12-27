// Vite plugins that embed the renderer in one self-contained page, and the notices
// of what is in it. Shared by the Python viewer and the MCP app.
import {readFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {build} from 'vite';

const root = resolve(import.meta.dirname, '../../..');

// The page always supplies its own worker. Drop the package's default one, which
// would otherwise ship as an unused second copy.
const withoutDefaultWorker = {
  name: 'without-default-worker',
  enforce: 'pre',
  transform(code, id) {
    if (!/\/wasm-renderer\/(?:src|dist)\/index\.[jt]s$/.test(id)) return;
    const result = code.replace(/new Worker\(new URL\("\.\/worker\.js", import\.meta\.url\), \{[^}]*\}\)/,
      '(() => { throw new Error("This page supplies its own worker"); })()');
    if (result === code) throw new Error('The default renderer worker has changed; update this build');
    return {code: result, map: null};
  },
};

// Compressed WASM is less than half the size, which matters in saved notebooks
// and for hosts that limit the size of an embedded page.
const compressedWasm = {
  name: 'compressed-wasm',
  enforce: 'pre',
  async transform(code, id) {
    if (!id.endsWith('/generated/kvickchart.js')) return;
    const data = gzipSync(await readFile(resolve(dirname(id), 'kvickchart_bg.wasm')), {level: 9}).toString('base64');
    const result = code.replace('fetch(new URL("./kvickchart_bg.wasm", import.meta.url))', () => `new Response(
      new Blob([Uint8Array.from(atob(${JSON.stringify(data)}), c => c.charCodeAt(0))]).stream()
        .pipeThrough(new DecompressionStream('gzip')))`);
    if (result === code) throw new Error('The WASM loader has changed; update this build');
    return {code: result, map: null};
  },
};

/**
 * Browsers refuse module workers in pages opened from disk, which would leave a
 * saved chart.html blank. Bundle the worker as one module, then turn it into a
 * classic script: the async wrapper keeps the top-level await of its WASM bindings.
 */
export async function rendererPlugins() {
  const [{output}] = await build({
    configFile: false,
    root,
    logLevel: 'warn',
    plugins: [withoutDefaultWorker, compressedWasm],
    build: {
      target: 'esnext',
      write: false,
      lib: {entry: resolve(root, 'packages/wasm-renderer/src/worker.ts'), formats: ['es']},
      rolldownOptions: {output: {codeSplitting: false}},
    },
  });
  const [chunk] = output;
  if (output.length !== 1 || chunk.type !== 'chunk' || chunk.imports.length || chunk.exports.length) {
    throw new Error('The page needs a self-contained worker without imports or exports');
  }
  const source = `URL.revokeObjectURL(self.location.href);(async()=>{${chunk.code.replaceAll('import.meta.url', 'self.location.href')}\n})();`;
  if (/\bimport\.meta\b|^export\b/m.test(source)) throw new Error('The worker still contains module syntax');
  new Function(source); // Fail the build on syntax a classic script cannot parse.
  return [withoutDefaultWorker, {
    name: 'classic-worker-source',
    resolveId: id => id === 'virtual:kvickchart-worker' ? '\0kvickchart-worker' : undefined,
    load: id => id === '\0kvickchart-worker' ? `export default ${JSON.stringify(source)}` : undefined,
  }];
}

/** Notices of the JavaScript dependencies that the page embeds. */
export const viewerNotices = () => Promise.all([['core', '@tanstack/store'], ['python', 'html-to-image']].map(async ([user, name]) => {
  const folder = resolve(root, 'packages', user, 'node_modules', name);
  const {version} = JSON.parse(await readFile(resolve(folder, 'package.json'), 'utf8'));
  return `${name} ${version}\n${await readFile(resolve(folder, 'LICENSE'), 'utf8')}`;
}));
