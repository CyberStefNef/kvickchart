import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { generatePages, pagesDir, publicDir } from "./build/pages.ts";

const workspace = resolve(import.meta.dirname, "../..");
const base = process.env.KVICKCHART_SITE_BASE_PATH ?? "/";
const port = Number(process.env.KVICKCHART_SITE_TEST_PORT ?? 59608);

/** Rebuilds the pages and reloads the browser when a guide changes. */
function guides(): Plugin {
  const directory = resolve(workspace, "docs/guide");
  return {
    name: "kvickchart-guides",
    configureServer(server) {
      server.watcher.add(directory);
      server.watcher.on("change", async (file) => {
        if (!file.startsWith(directory)) return;
        try {
          await generatePages(base);
          server.ws.send({ type: "full-reload" });
        } catch (error) {
          server.config.logger.error(String(error));
        }
      });
    },
  };
}

export default defineConfig(async () => ({
  root: pagesDir,
  publicDir,
  base,
  appType: "mpa" as const,
  build: {
    outDir: resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    rolldownOptions: { input: await generatePages(base) },
  },
  server: { host: "127.0.0.1", port, strictPort: true, fs: { allow: [workspace] } },
  preview: { host: "127.0.0.1", port, strictPort: true },
  worker: { format: "es" as const },
  resolve: {
    alias: [
      { find: /^@site\//, replacement: `${resolve(import.meta.dirname, "src")}/` },
      { find: /^@\/lib\/utils$/, replacement: resolve(import.meta.dirname, "src/lib/utils.ts") },
      { find: /^@\/components\/ui\//, replacement: `${workspace}/registry/default/ui/` },
      { find: /^@\/components\//, replacement: `${workspace}/registry/default/blocks/` },
      { find: /^@kvickchart\/(core|react|wasm-renderer)$/, replacement: `${workspace}/packages/$1/src/index.ts` },
    ],
  },
  plugins: [guides(), tailwindcss(), viteReact()],
}));
