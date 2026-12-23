import { build } from "vite";
import { resolve } from "node:path";
import {readFile,rm,writeFile} from "node:fs/promises";
const root = resolve(import.meta.dirname, "../../..");
// Earlier builds left content-hashed workers here. emptyOutDir stays false (outDir
// holds the Python sources), so drop them or they would ship in the wheel and sdist.
await rm(resolve(import.meta.dirname, "../src/kvickchart/assets"), { recursive: true, force: true });
// Browsers refuse module workers in pages opened from disk, which would leave a
// saved chart.html blank. Bundle the worker as one module, then turn it into a
// classic script: the async wrapper keeps the top-level await of its WASM bindings.
// The viewer always supplies that worker. Drop the package's default one, which
// would otherwise ship as an unused second copy.
const withoutDefaultWorker = {
  name: "without-default-worker",
  enforce: "pre",
  transform(code, id) {
    if (!/\/wasm-renderer\/(?:src|dist)\/index\.[jt]s$/.test(id)) return;
    const result = code.replace(/new Worker\(new URL\("\.\/worker\.js", import\.meta\.url\), \{[^}]*\}\)/,
      '(() => { throw new Error("The Python viewer supplies its own worker"); })()');
    if (result === code) throw new Error("The default renderer worker has changed; update this build");
    return { code: result, map: null };
  },
};
const [workerBuild] = await build({
  configFile: false,
  root,
  logLevel: "warn",
  plugins: [withoutDefaultWorker],
  build: {
    target: "esnext",
    write: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    lib: { entry: resolve(root, "packages/wasm-renderer/src/worker.ts"), formats: ["es"] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const workerChunks = workerBuild.output.filter(({ type }) => type === "chunk");
if (workerBuild.output.length !== 1 || workerChunks[0].imports.length || workerChunks[0].exports.length) {
  throw new Error("The Python viewer needs a self-contained worker without imports or exports");
}
const workerSource = `URL.revokeObjectURL(self.location.href);(async()=>{${workerChunks[0].code.replaceAll("import.meta.url", "self.location.href")}\n})();`;
if (/\bimport\.meta\b|^export\b/m.test(workerSource)) throw new Error("The worker still contains module syntax");
new Function(workerSource); // Fail the build on syntax a classic script cannot parse.
const inlineWorker = {
  name: "classic-worker-source",
  resolveId: id => id === "virtual:kvickchart-worker" ? "\0kvickchart-worker" : undefined,
  load: id => id === "\0kvickchart-worker" ? `export default ${JSON.stringify(workerSource)}` : undefined,
};
await build({
  configFile: false,
  root,
  plugins: [withoutDefaultWorker, inlineWorker, {name: 'framework-free-viewer',generateBundle(_,bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue;
      for (const id of Object.keys(chunk.modules)) {
        if (/\/(?:react|react-dom|scheduler|react-store)\//.test(id)) throw new Error(`Python viewer must not bundle React: ${id}`);
      }
    }
  }}],
  build: {
    target: "esnext",
    lib: { entry: resolve(import.meta.dirname, "renderer.ts"), name: "KvickChartViewer", formats: ["iife"], fileName: () => "viewer.js" },
    outDir: resolve(import.meta.dirname, "../src/kvickchart"),
    emptyOutDir: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

// Preserve notices for the JavaScript dependencies embedded into viewer.js.
const notices=await Promise.all(['@tanstack/store','html-to-image'].map(async name=>{
  const path=resolve(root,'node_modules',name);
  const pkg=JSON.parse(await readFile(resolve(path,'package.json'),'utf8'));
  return `${name} ${pkg.version}\n${await readFile(resolve(path,'LICENSE'),'utf8')}`;
}));
await writeFile(resolve(import.meta.dirname,'../THIRD_PARTY_NOTICES.txt'),notices.join('\n\n---\n\n'));
