import { build } from "vite";
import { resolve } from "node:path";
import {writeFile} from "node:fs/promises";
import {rendererPlugins,viewerNotices} from "./worker-plugin.mjs";
const root = resolve(import.meta.dirname, "../../..");
await build({
  configFile: false,
  root,
  plugins: [...await rendererPlugins(), {name: 'framework-free-viewer',generateBundle(_,bundle) {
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
    emptyOutDir: false, // The Python sources are here too.
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

await writeFile(resolve(import.meta.dirname,'../THIRD_PARTY_NOTICES.txt'),(await viewerNotices()).join('\n\n---\n\n'));
