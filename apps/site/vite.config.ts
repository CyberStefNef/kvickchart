import { readFileSync } from "node:fs";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import mdx from "fumadocs-mdx/vite";
import { defineConfig } from "vite";

const deploymentOutDir = process.env.KVICKCHART_SITE_OUT_DIR;
const testPort = Number(process.env.KVICKCHART_SITE_TEST_PORT ?? 59608);

export default defineConfig({
  base: process.env.KVICKCHART_SITE_BASE_PATH ?? "/",
  define: { "import.meta.env.KVICKCHART_PACKAGE_VERSION": JSON.stringify(JSON.parse(readFileSync(new URL("../../packages/react/package.json", import.meta.url), "utf8")).version), "import.meta.env.KVICKCHART_DOCS_ORIGIN": JSON.stringify(process.env.KVICKCHART_DOCS_ORIGIN ? new URL(process.env.KVICKCHART_DOCS_ORIGIN).origin : "") },
  build: deploymentOutDir
    ? {
        emptyOutDir: true,
        outDir: deploymentOutDir,
      }
    : undefined,
  ssr: deploymentOutDir
    ? {
        noExternal: true,
      }
    : undefined,
  server: {
    host: "127.0.0.1",
    port: testPort,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: testPort,
    strictPort: true,
  },
  worker: {
    format: "es",
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
      "@kvickchart/core": new URL("../../packages/core/src/index.ts", import.meta.url).pathname,
      "@kvickchart/react": new URL("../../packages/react/src/index.ts", import.meta.url).pathname,
      "@kvickchart/wasm-renderer": new URL(
        "../../packages/wasm-renderer/src/index.ts",
        import.meta.url,
      ).pathname,
    },
    tsconfigPaths: true,
  },
  plugins: [
    mdx(),
    tailwindcss(),
    tanstackStart({
      pages: [{ path: "/api/docs-data.json" }, { path: "/api/search" }],
      prerender: {
        enabled: true,
        crawlLinks: true,
        failOnError: true,
      },
    }),
    viteReact(),
  ],
});
