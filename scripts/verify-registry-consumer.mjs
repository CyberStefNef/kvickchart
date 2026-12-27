import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, expect } from "@playwright/test";
import { readRelease } from "./release.mjs";

const workspaceRoot = resolve(import.meta.dirname, "..");
const { values: options } = parseArgs({ options: { packages: { type: "string" }, registry: { type: "string" } } });
if (options.packages && options.registry) throw new Error("Public registry verification must not override package dependencies.");
const packageDirectory = options.packages && resolve(workspaceRoot, options.packages);
const release = packageDirectory && await readRelease(packageDirectory);
const publicRegistry = options.registry && new URL(options.registry.endsWith("/") ? options.registry : `${options.registry}/`);
const registry = JSON.parse(await readFile(resolve(workspaceRoot, "registry.json"), "utf8"));
const blocks = registry.items.filter(item => item.type === "registry:block");
const families = await Promise.all(blocks.filter(item => !["kvick-chart-basic", "kvick-chart-signals", "kvick-chart-remote"].includes(item.name)).map(async item => ({
  ...item,
  component: (await readFile(resolve(workspaceRoot, item.files[0].path), "utf8")).match(/export function (\w+)/)[1],
})));
const fixtureRoot = await mkdtemp(join(tmpdir(), "kvickchart-registry-consumer-"));
const viteCli = resolve(fixtureRoot, "node_modules/vite/bin/vite.js");
const tscCli = resolve(fixtureRoot, "node_modules/typescript/bin/tsc");
let preview;
let browser;

try {
  await run(process.execPath, [resolve(workspaceRoot, "scripts/build-registry.mjs")]);
  await writeConsumerFiles();
  const manifestPath = resolve(fixtureRoot, "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  // A version that was published a minute ago must install too.
  const settings = ["minimumReleaseAge: 0"];
  if (!publicRegistry) settings.push("overrides:");
  for (const name of publicRegistry ? [] : ["core", "wasm-renderer", "react"]) {
    const pkg = JSON.parse(await readFile(resolve(workspaceRoot, `packages/${name}/package.json`), "utf8"));
    if (release) {
      const candidate = release.packages.find(item => item.name === pkg.name);
      manifest.dependencies[pkg.name] = `file:${resolve(packageDirectory, candidate.file)}`;
    } else {
      await run("pnpm", ["--filter", pkg.name, "pack", "--ignore-scripts", "--pack-destination", fixtureRoot], workspaceRoot);
      manifest.dependencies[pkg.name] = `file:./kvickchart-${name}-${pkg.version}.tgz`;
    }
    settings.push(`  "${pkg.name}": "${manifest.dependencies[pkg.name]}"`);
  }
  await writeFile(resolve(fixtureRoot, "pnpm-workspace.yaml"), `${settings.join("\n")}\n`);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  if (!publicRegistry) await run("pnpm", ["install", "--ignore-scripts", "--no-frozen-lockfile"]);
  await installRegistryFiles();
  await run("pnpm", ["install", "--ignore-scripts", "--no-frozen-lockfile"]);
  if (publicRegistry) {
    const expected = JSON.parse(await readFile(resolve(workspaceRoot, "packages/react/package.json"), "utf8")).version;
    for (const name of ["core", "wasm-renderer", "react"]) {
      const installed = JSON.parse(await readFile(resolve(fixtureRoot, `node_modules/@kvickchart/${name}/package.json`), "utf8"));
      if (installed.version !== expected) throw new Error(`Public install resolved ${installed.name}@${installed.version}; expected ${expected}.`);
      process.stdout.write(`The public registry served ${installed.name}@${installed.version}.\n`);
    }
  }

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

  const url = `http://127.0.0.1:${port}/consumer/`;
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
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  await page.locator("canvas").focus();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Chart keyboard help" })).toBeVisible();
  await page.getByRole("button", { name: "Close help" }).click();
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByRole("dialog", { name: "Chart data", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Toggle chart" }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "Toggle chart" }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Dense example" }).click();
  await page.getByRole("button", { name: "Series", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search series" }).fill("signal-040");
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await page.getByRole("button", { name: "Isolate signal-040", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore visibility" })).toBeEnabled();
  await page.getByRole("button", { name: "Close series" }).click();
  await page.getByRole("button", { name: "Series", exact: true }).click();
  await page.getByRole("button", { name: "Restore visibility" }).click();
  await expect(page.getByRole("button", { name: "Restore visibility" })).toBeDisabled();
  await page.getByRole("button", { name: "Close series" }).click();
  await page.getByRole("button", { name: "Remote example" }).click();
  await expect(page.locator('canvas[aria-label="Remote signal"]')).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("Preparing chart…")).toHaveCount(0, { timeout: 30000 });
  await page.locator("canvas").focus();
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByText(/720 observations loaded/)).toBeVisible();
  for (const family of families) {
    await page.getByRole("combobox", { name: "Chart family" }).selectOption(family.name);
    await expect(page.locator("canvas")).toBeVisible();
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas");
      if (!canvas || !canvas.width) return false;
      const copy = document.createElement("canvas");
      copy.width = canvas.width; copy.height = canvas.height;
      const context = copy.getContext("2d");
      context.drawImage(canvas, 0, 0);
      const pixels = context.getImageData(0, 0, copy.width, copy.height).data;
      let colored = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 0 && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 20) colored++;
      }
      return colored > 40;
    });
    await page.locator("canvas").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Shift+Enter");
    await expect(page.getByRole("table")).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas");
      const copy = document.createElement("canvas"); copy.width = canvas.width; copy.height = canvas.height;
      const context = copy.getContext("2d"); context.drawImage(canvas, 0, 0);
      const pixel = context.getImageData(2, 2, 1, 1).data;
      return pixel[3] === 255 && pixel[0] < 60;
    });
    await page.getByRole("button", { name: "Toggle theme" }).click();
    process.stdout.write(`Verified installed ${family.name}: rendered marks, keyboard inspection, data table, and theme update.\n`);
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
    "The shadcn installer and isolated package tarballs typecheck, build, and render under a deployment base path.\n",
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
  const addresses = [];
  for (const item of blocks) {
    if (publicRegistry) { addresses.push(new URL(`${item.name}.json`, publicRegistry).href); continue; }
    const built = JSON.parse(await readFile(resolve(workspaceRoot, `apps/site/.generated/public/r/${item.name}.json`), "utf8"));
    const version = JSON.parse(await readFile(resolve(workspaceRoot, "packages/react/package.json"), "utf8")).version;
    if (!built.dependencies.includes(`@kvickchart/react@${version}`)) throw new Error(`Registry version mismatch: ${item.name}`);
    // The unpublished candidate is already installed from the retained tarballs.
    // Public verification uses the hosted item unchanged, including its npm pin.
    built.dependencies = built.dependencies.filter(dependency => !dependency.startsWith("@kvickchart/"));
    const path = resolve(fixtureRoot, `${item.name}.json`);
    await writeFile(path, JSON.stringify(built));
    addresses.push(path);
  }
  await run(process.execPath, [
    resolve(workspaceRoot, "node_modules/shadcn/dist/index.js"), "add",
    ...addresses,
    "--yes", "--overwrite", "--cwd", fixtureRoot,
  ]);
  await mkdir(resolve(fixtureRoot, "public"), { recursive: true });
  await writeFile(resolve(fixtureRoot, "public/signal.columns"), await readFile(resolve(workspaceRoot, "apps/site/.generated/public/examples/signal.columns")));
}

async function writeConsumerFiles() {
  await writeFile(resolve(fixtureRoot, "components.json"), JSON.stringify({
    $schema: "https://ui.shadcn.com/schema.json",
    style: "new-york", rsc: false, tsx: true,
    tailwind: { config: "", css: "styles.css", baseColor: "neutral", cssVariables: true, prefix: "" },
    aliases: { components: "@/components", utils: "@/lib/utils", ui: "@/components/ui", lib: "@/lib", hooks: "@/hooks" },
  }, null, 2));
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
import { KvickChartSignals } from "@/components/kvick-chart-signals";
import { KvickChartRemote } from "@/components/kvick-chart-remote";
${families.map(item => `import { ${item.component} } from "@/components/${item.name}";`).join("\n")}
import "./styles.css";
const families = { ${families.map(item => `${JSON.stringify(item.name)}: ${item.component}`).join(", ")} };

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element.");

function Consumer() {
  const [view, setView] = React.useState("basic");
  const [mounted, setMounted] = React.useState(true);
  const Family = families[view as keyof typeof families];
  return <><nav>
    <button onClick={() => document.documentElement.classList.toggle("dark")}>Toggle theme</button>
    <select aria-label="Chart family" value={view} onChange={event => setView(event.target.value)}>
      <option value="basic">Basic</option>
      {Object.keys(families).map(name => <option key={name} value={name}>{name}</option>)}
    </select>
    <button onClick={() => setMounted(value => !value)}>Toggle chart</button>
    <button onClick={() => setView("basic")}>Basic example</button>
    <button onClick={() => setView("signals")}>Dense example</button>
    <button onClick={() => setView("remote")}>Remote example</button>
  </nav>{mounted && (Family ? <Family key={view} /> : view === "basic" ? <KvickChartBasic /> : view === "signals" ? <KvickChartSignals seriesCount={64} /> : <KvickChartRemote url="/consumer/signal.columns" />)}</>;
}
createRoot(root).render(<React.StrictMode><Consumer /></React.StrictMode>);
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

.dark {
  --background: oklch(0.18 0 0);
  --foreground: oklch(0.95 0 0);
  --border: oklch(0.32 0 0);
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
  base: "/consumer/",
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
          react: "^19.3.1",
          "react-dom": "^19.3.1",
          "tailwind-merge": "^3.7.3",
        },
        devDependencies: {
          "@types/react": "^19.3.4",
          "@types/react-dom": "^19.3.0",
          tailwindcss: "^4.3.5",
          "@tailwindcss/vite": "^4.3.5",
          "@vitejs/plugin-react": "^6.4.0",
          typescript: "^7.1.2",
          vite: "^8.4.6",
        },
      },
      null,
      2,
    )}\n`,
  );
}

function run(command, args, cwd = fixtureRoot) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd,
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
