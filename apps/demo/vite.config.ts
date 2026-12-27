import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 59607,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 59607,
    strictPort: true,
  },
  worker: {
    format: "es",
  },
  resolve: {
    alias: [{
      // Only the main entry, so that the stylesheet still resolves.
      find: /^@kvickchart\/react$/,
      replacement: new URL("../../packages/react/src/index.ts", import.meta.url).pathname,
    }],
    tsconfigPaths: true,
  },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});
