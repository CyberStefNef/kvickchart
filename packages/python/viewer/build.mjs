import { build } from "vite";
import { resolve } from "node:path";
import {readFile,rm,writeFile} from "node:fs/promises";
const root = resolve(import.meta.dirname, "../../..");
// emptyOutDir stays false (outDir holds the Python sources), so drop stale
// content-hashed workers that would otherwise ship in every wheel and sdist.
await rm(resolve(import.meta.dirname, "../src/kvickchart/assets"), { recursive: true, force: true });
await build({
  configFile: false,
  root,
  plugins: [{name: 'framework-free-viewer',generateBundle(_,bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue;
      for (const id of Object.keys(chunk.modules)) {
        if (/\/(?:react|react-dom|scheduler|react-store)\//.test(id)) throw new Error(`Python viewer must not bundle React: ${id}`);
      }
    }
  }}],
  worker: { format: "es", rollupOptions: { output: { inlineDynamicImports: true } } },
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
