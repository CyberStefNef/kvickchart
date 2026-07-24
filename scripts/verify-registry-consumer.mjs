import { spawn } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";

const workspaceRoot = resolve(import.meta.dirname, "..");
const fixtureRoot = await mkdtemp(join(tmpdir(), "kvickchart-registry-consumer-"));
const viteCli = resolve(workspaceRoot, "node_modules/vite/bin/vite.js");
const tscCli = resolve(workspaceRoot, "node_modules/typescript/bin/tsc");
let preview;
let browser;

try {
  await symlink(
    resolve(workspaceRoot, "node_modules"),
    resolve(fixtureRoot, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await installRegistryFiles();
  await writeConsumerFiles();

  await run(process.execPath, [tscCli, "--project", "tsconfig.json", "--noEmit"]);
  await run(process.execPath, [viteCli, "build"]);

  const port = await availablePort();
  preview = spawn(
    process.execPath,
    [
      viteCli,
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd: fixtureRoot,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  preview.stdout.pipe(process.stdout);
  preview.stderr.pipe(process.stderr);

  const url = `http://127.0.0.1:${port}/`;
  await waitForServer(url, preview);

  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: {
      width: 1000,
      height: 760,
    },
  });
  const pageErrors = [];
  const consoleErrors = [];
  const assetResponses = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (/\/(?:worker-[^/]+\.js|kvickchart_bg-[^/]+\.wasm)$/.test(path)) {
      assetResponses.push({
        path,
        status: response.status(),
      });
    }
  });
  await page.goto(url);
  const chart = page.locator('[data-slot="kvick-chart"]');
  await chart.waitFor({ state: "visible" });
  try {
    await page.waitForFunction(() => {
      const canvas = document.querySelector(
        'canvas[aria-label="Value over time"]',
      );
      if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0) {
        return false;
      }
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");
      if (!context) return false;
      context.drawImage(canvas, 0, 0);
      const pixels = context.getImageData(
        0,
        0,
        copy.width,
        copy.height,
      ).data;
      for (let index = 0; index < pixels.length; index += 4 * 97) {
        if (
          pixels[index + 3] !== 0 &&
          (pixels[index] < 248 ||
            pixels[index + 1] < 248 ||
            pixels[index + 2] < 248)
        ) {
          return true;
        }
      }
      return false;
    });
  } catch (error) {
    const state = await chart.evaluate((node) => ({
      renderStatus: node.getAttribute("data-render-status"),
      surfaceStatus: node.getAttribute("data-surface-status"),
      text: node.textContent,
    }));
    throw new Error(
      [
        error instanceof Error ? error.message : String(error),
        `Chart state: ${JSON.stringify(state)}`,
        `Page errors: ${JSON.stringify(pageErrors)}`,
        `Console errors: ${JSON.stringify(consoleErrors)}`,
      ].join("\n"),
    );
  }
  await page.locator('canvas[aria-label="Value over time"]').waitFor({
    state: "visible",
  });
  if (
    !assetResponses.some(
      ({ path, status }) => path.endsWith(".wasm") && status === 200,
    ) ||
    !assetResponses.some(
      ({ path, status }) => /\/worker-[^/]+\.js$/.test(path) && status === 200,
    )
  ) {
    throw new Error(
      `Registry consumer did not load its worker and WASM assets: ${JSON.stringify(assetResponses)}`,
    );
  }
  if (pageErrors.length > 0 || consoleErrors.length > 0) {
    throw new Error(
      [
        `Page errors: ${JSON.stringify(pageErrors)}`,
        `Console errors: ${JSON.stringify(consoleErrors)}`,
      ].join("\n"),
    );
  }

  process.stdout.write(
    "Registry files typecheck, build, and render from the public package boundary.\n",
  );
} finally {
  await browser?.close();
  if (preview && preview.exitCode === null) {
    preview.kill("SIGTERM");
    await Promise.race([
      new Promise((resolveExit) => preview.once("exit", resolveExit)),
      new Promise((resolveTimeout) => setTimeout(resolveTimeout, 2_000)),
    ]);
  }
  await rm(fixtureRoot, { recursive: true, force: true });
}

async function installRegistryFiles() {
  const registry = JSON.parse(
    await readFile(resolve(workspaceRoot, "registry.json"), "utf8"),
  );
  for (const item of registry.items) {
    for (const file of item.files ?? []) {
      const source = resolve(workspaceRoot, file.path);
      const destination = resolve(fixtureRoot, file.target);
      const targetFromFixture = relative(fixtureRoot, destination);
      if (
        targetFromFixture === ".." ||
        targetFromFixture.startsWith(`..${sep}`)
      ) {
        throw new Error(`Registry target escapes the consumer: ${file.target}`);
      }
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(source, destination);
    }
  }
}

async function writeConsumerFiles() {
  await mkdir(resolve(fixtureRoot, "lib"), { recursive: true });
  await writeFile(
    resolve(fixtureRoot, "lib/utils.ts"),
    `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,
  );
  await writeFile(
    resolve(fixtureRoot, "main.tsx"),
    `import * as React from "react";
import { createRoot } from "react-dom/client";
import { KvickChartBasic } from "@/components/kvick-chart-basic";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element.");

createRoot(root).render(
  <React.StrictMode>
    <KvickChartBasic />
  </React.StrictMode>,
);
`,
  );
  await writeFile(
    resolve(fixtureRoot, "styles.css"),
    `@import "tailwindcss";

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-border: var(--border);
  --color-ring: var(--ring);
}

:root {
  --background: oklch(0.99 0 0);
  --foreground: oklch(0.18 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.18 0 0);
  --primary: oklch(0.55 0.16 210);
  --muted: oklch(0.95 0 0);
  --muted-foreground: oklch(0.48 0 0);
  --accent: oklch(0.93 0.02 210);
  --border: oklch(0.86 0 0);
  --ring: oklch(0.55 0.16 210);
}

html,
body,
#root {
  min-height: 100%;
}

body {
  margin: 0;
  padding: 2rem;
  background: var(--background);
  color: var(--foreground);
  font-family: system-ui, sans-serif;
}
`,
  );
  await writeFile(
    resolve(fixtureRoot, "index.html"),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>KvickChart registry consumer</title>
  </head>
  <body>
    <main id="root"></main>
    <script type="module" src="/main.tsx"></script>
  </body>
</html>
`,
  );
  await writeFile(
    resolve(fixtureRoot, "vite.config.ts"),
    `import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    tsconfigPaths: true,
  },
  worker: {
    format: "es",
  },
});
`,
  );
  await writeFile(
    resolve(fixtureRoot, "tsconfig.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          lib: ["ES2022", "DOM", "DOM.Iterable"],
          jsx: "react-jsx",
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          baseUrl: ".",
          paths: {
            "@/*": ["./*"],
          },
          types: ["vite/client"],
          isolatedModules: true,
          moduleDetection: "force",
        },
        include: ["**/*.ts", "**/*.tsx"],
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    resolve(fixtureRoot, "package.json"),
    `${JSON.stringify(
      {
        name: "kvickchart-registry-consumer",
        private: true,
        type: "module",
        dependencies: {
          "@kvickchart/react": "*",
          clsx: "^2.1.1",
          react: "^19.2.7",
          "react-dom": "^19.2.7",
          "tailwind-merge": "^3.6.0",
        },
        devDependencies: {
          "@tailwindcss/vite": "^4.3.0",
          "@vitejs/plugin-react": "^5.1.1",
          typescript: "~5.7.2",
          vite: "^8.0.16",
        },
      },
      null,
      2,
    )}\n`,
  );
}

function run(command, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: fixtureRoot,
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`${command} terminated with signal ${signal}`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`${command} exited with code ${code ?? 1}`));
        return;
      }
      resolveRun();
    });
  });
}

function availablePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a registry consumer port."));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolvePort(port);
      });
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Registry consumer preview exited with ${child.exitCode}.`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The preview server is still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(`Timed out waiting for ${url}.`);
}
