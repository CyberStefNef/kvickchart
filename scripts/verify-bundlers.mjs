// Loads the packed npm packages through Vite development servers, Vite builds, and
// a webpack build, then checks renderer lifecycles in the webpack page.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { parseArgs } from "node:util";
import { chromium, expect } from "@playwright/test";
import { columnsResponse } from "../packages/react/src/server.ts";
import { readRelease } from "./release.mjs";

const workspaceRoot = resolve(import.meta.dirname, "..");
const { values: options } = parseArgs({ options: { packages: { type: "string" } } });
const packageDirectory = options.packages && resolve(workspaceRoot, options.packages);
const release = packageDirectory && await readRelease(packageDirectory);
const fixtureRoot = await mkdtemp(join(tmpdir(), "kvickchart-bundlers-"));
// Vite 6 and 7 need the setting that the install guide documents; Vite 8 does not.
const viteVersions = [
  { major: 6, config: { optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] } } },
  { major: 7, config: { optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] } } },
  { major: 8, config: {} },
];
let browser;

try {
  await writeFixture();
  await run("pnpm", ["install", "--ignore-scripts", "--no-frozen-lockfile"]);
  browser = await chromium.launch();

  for (const { major } of viteVersions) {
    const cli = resolve(fixtureRoot, `node_modules/vite${major}/bin/vite.js`);
    const config = ["--config", `vite${major}.config.js`];
    await withDevServer([cli, ...config], async (url) => {
      await verifyDrawn(url);
      process.stdout.write(`Vite ${major} development server: chart drawn.\n`);
    });
    await run(process.execPath, [cli, "build", ...config]);
    await withStaticServer(`dist-vite${major}`, async (url) => {
      await verifyDrawn(url);
      process.stdout.write(`Vite ${major} build: chart drawn.\n`);
    });
  }

  await run(process.execPath, [resolve(fixtureRoot, "node_modules/webpack/bin/webpack.js")]);
  await writeFile(resolve(fixtureRoot, "dist-webpack/index.html"), page('<script src="main.js"></script>'));
  await withStaticServer("dist-webpack", async (url) => {
    await verifyDrawn(url);
    process.stdout.write("webpack 5 build: chart drawn.\n");
    await verifyLifecycles(url);
    await verifyStream(url);
    process.stdout.write("A stream draws while it arrives, grows, retries, and frees its worker.\n");
    process.stdout.write("Renderer replacement, hiding, updates, and failures behave as documented.\n");
  });
} finally {
  await browser?.close();
  await rm(fixtureRoot, { recursive: true, force: true });
}

async function verifyDrawn(url) {
  const { page, errors } = await openPage(url);
  await expectDrawn(page, errors);
  // The finished chart arrives with its stylesheet, also in builds that drop unused files.
  await page.getByRole("button", { name: "Finished chart" }).click();
  const finished = page.locator('[data-slot="kvick-chart"]');
  await expect(finished).toHaveAttribute("data-render-status", "rendered", { timeout: 60_000 });
  await expect(finished).toHaveCSS("height", "400px");
  expect(errors).toEqual([]);
  await page.close();
}

async function verifyLifecycles(url) {
  const { page, errors } = await openPage(url);
  await expectDrawn(page, errors);

  await page.getByRole("button", { name: "Append" }).click();
  await page.getByRole("button", { name: "Render again" }).click();
  await expect(page.getByLabel("Rows")).toHaveText("121");
  await page.getByRole("button", { name: "Replace definition" }).click();
  await expect(page.getByLabel("Series")).toHaveText("replaced");

  for (const step of ["Replace renderer", "Default renderer"]) {
    await page.getByRole("button", { name: step }).click();
    await expectNewCanvas(page, errors);
  }
  await page.getByRole("button", { name: "Hide" }).click();
  await expect(page.locator("canvas")).toBeHidden();
  // Let the hidden chart release its renderer.
  await page.waitForTimeout(100);
  await page.getByRole("button", { name: "Show" }).click();
  await expectNewCanvas(page, errors);
  // The definition and appended row survive all of these.
  await expect(page.getByLabel("Rows")).toHaveText("121");
  await expect(page.getByLabel("Series")).toHaveText("replaced");

  const region = await page.locator('[aria-live="polite"]').elementHandle();
  await page.locator("canvas").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('[aria-live="polite"]')).not.toBeEmpty();
  expect(await region.evaluate((node) => node.isConnected)).toBe(true);

  await page.getByRole("button", { name: "Transfer data" }).click();
  await expectDrawn(page, errors);
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await expect(page.getByRole("alert")).toContainText("transferOwnership");
  expect(errors).toEqual([]);
  await page.close();

  const bare = await openPage(url, () => { delete globalThis.ResizeObserver; });
  await expectDrawn(bare.page, bare.errors);
  expect(bare.errors).toEqual([]);
  await bare.page.close();

  const refused = await openPage(url, () => {
    globalThis.Worker = class { constructor() { throw new DOMException("Blocked", "SecurityError"); } };
  });
  await expect(refused.page.getByRole("alert")).toContainText("refused to start");
  await refused.page.close();

  const blocked = await openPage(`${url}?csp`);
  await expect(blocked.page.getByRole("alert")).toContainText("worker");
  await blocked.page.close();
}

/** The server answers with the first values only until the page asks for `/release`. */
async function verifyStream(url) {
  const { page, errors } = await openPage(url, () => {
    globalThis.workers = 0;
    globalThis.Worker = class extends Worker {
      constructor(...args) { super(...args); globalThis.workers += 1; }
      terminate() { globalThis.workers -= 1; super.terminate(); }
    };
  });
  await expectDrawn(page, errors);
  const before = await page.evaluate(() => globalThis.workers);
  await page.getByRole("button", { name: "Stream", exact: true }).click();
  const streamed = page.locator('[data-slot="kvick-chart"]');
  const count = page.getByLabel("Streamed", { exact: true });
  await expect(count).toHaveText("1000 loading", { timeout: 60_000 });
  await expect(streamed).toHaveAttribute("data-render-status", "rendered");
  await page.evaluate(() => fetch("/release"));
  await expect(count).toHaveText("2000 done");
  await expect(streamed).toHaveAttribute("data-render-status", "rendered");
  expect(errors).toEqual([]);

  // A failed load keeps the chart. A new source needs a new canvas, which the last picture covers.
  await page.evaluate(() => {
    globalThis.covered = false;
    new MutationObserver(() => {
      globalThis.covered ||= document.querySelector("[data-kvick-last-picture]") !== null;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole("button", { name: "Flaky stream" }).click();
  await expect(count).toHaveText("Source request failed (503)");
  await expect(streamed).toHaveAttribute("data-render-status", "rendered");
  await expect(streamed.getByRole("alert")).toContainText("Loading failed");
  await streamed.getByRole("button", { name: "Try again" }).click();
  await expect(count).toHaveText("3 done");
  await expect(streamed).toHaveAttribute("data-render-status", "rendered");
  await expect(streamed.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.covered)).toBe(true);
  await expect(page.locator("[data-kvick-last-picture]")).toHaveCount(0);

  // The zoom would show nothing of data from another time.
  await streamed.locator("canvas").focus();
  for (const key of ["Enter", "+", "+"]) await page.keyboard.press(key);
  const range = page.getByLabel("Streamed range");
  await expect(range).not.toHaveText("all");
  await page.getByRole("button", { name: "Later stream" }).click();
  await expect(range).toHaveText("all");
  await expect(streamed.locator(".kvick-axis-tick-label").filter({ hasText: /5,?00/ }).first()).toBeVisible();

  await page.getByRole("button", { name: "Empty stream" }).click();
  await expect(streamed).toContainText("No data to display");

  // Without earlier data, the message takes the place of the chart.
  await page.getByRole("button", { name: "No stream" }).click();
  await page.getByRole("button", { name: "Missing stream" }).click();
  await expect(count).toHaveText("Source request failed (404)");
  const failed = page.locator('[data-slot="kvick-chart-stream"]');
  await expect(failed.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(failed).toHaveCSS("height", "400px");
  await page.getByRole("button", { name: "No stream" }).click();
  await expect.poll(() => page.evaluate(() => globalThis.workers)).toBe(before);
  await page.close();
}

async function openPage(url, initScript) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  if (initScript) await page.addInitScript(initScript);
  await page.goto(url, { timeout: 60_000 });
  return { page, errors };
}

/** The previous canvas belongs to the previous renderer. */
async function expectNewCanvas(page, errors) {
  await expect(page.locator("canvas[data-seen]")).toHaveCount(0);
  await expectDrawn(page, errors);
}

async function expectDrawn(page, errors) {
  try {
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas");
      if (!canvas?.width || !document.querySelector('[data-state="ready"]')) return false;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d");
      context.drawImage(canvas, 0, 0);
      const pixels = context.getImageData(0, 0, copy.width, copy.height).data;
      let colored = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 0 && pixels[i + 1] - pixels[i] > 40) colored += 1;
      }
      if (colored < 100) return false;
      canvas.dataset.seen = "";
      return true;
    }, undefined, { timeout: 60_000 });
  } catch (error) {
    throw new Error(`${error.message}\nPage: ${await page.locator("body").innerText()}\nErrors: ${JSON.stringify(errors)}`);
  }
}

async function writeFixture() {
  const dependencies = {
    react: "^19.3.1",
    "react-dom": "^19.3.1",
    webpack: "^5.0.0",
    "webpack-cli": "^8.0.0",
    "css-loader": "^7.0.0",
    "style-loader": "^4.0.0",
  };
  for (const { major } of viteVersions) dependencies[`vite${major}`] = `npm:vite@^${major}.0.0`;
  const overrides = [];
  for (const name of ["core", "wasm-renderer", "react"]) {
    const { name: packageName, version } = JSON.parse(
      await readFile(resolve(workspaceRoot, `packages/${name}/package.json`), "utf8"),
    );
    let file;
    if (release) {
      file = `file:${resolve(packageDirectory, release.packages.find((item) => item.name === packageName).file)}`;
    } else {
      await run("pnpm", ["--filter", packageName, "pack", "--ignore-scripts", "--pack-destination", fixtureRoot], workspaceRoot);
      file = `file:./kvickchart-${name}-${version}.tgz`;
    }
    // An application only installs the React package itself.
    if (name === "react") dependencies[packageName] = file;
    else overrides.push(`  "${packageName}": "${file}"`);
  }
  await writeFile(resolve(fixtureRoot, "package.json"), JSON.stringify({ private: true, dependencies }, null, 2));
  await writeFile(resolve(fixtureRoot, "pnpm-workspace.yaml"), `overrides:\n${overrides.join("\n")}\n`);
  await writeFile(resolve(fixtureRoot, "index.html"), page('<script type="module" src="/main.js"></script>'));
  // Only this page replaces the renderer. The application itself does not depend on the package,
  // so that Vite has to find it as in an application installed with pnpm.
  await writeFile(resolve(fixtureRoot, "webpack.js"), `import { createDefaultWasmRendererBridge } from "@kvickchart/wasm-renderer";
globalThis.createRenderer = createDefaultWasmRendererBridge;
import("./main.js");
`);
  await writeFile(resolve(fixtureRoot, "webpack.config.js"), `const installed = require("node:fs").realpathSync("node_modules/@kvickchart/react");
module.exports = {
  mode: "production",
  entry: "./webpack.js",
  resolve: { alias: { "@kvickchart/wasm-renderer": require("node:path").resolve(installed, "../wasm-renderer") } },
  output: { path: ${JSON.stringify(resolve(fixtureRoot, "dist-webpack"))} },
  performance: { hints: false },
  module: { rules: [{ test: /\\.css$/, use: ["style-loader", "css-loader"] }] },
};\n`);
  for (const { major, config } of viteVersions) {
    await writeFile(resolve(fixtureRoot, `vite${major}.config.js`), `module.exports = ${JSON.stringify({
      ...config,
      cacheDir: `node_modules/.vite${major}`,
      build: { outDir: `dist-vite${major}` },
    }, null, 2)};\n`);
  }
  await writeFile(resolve(fixtureRoot, "main.js"), `import { Activity, createElement as h, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Chart, KvickChart, defineChart, nullableNumericField, useEditableDefinition, useKvickChart, useWasmStream } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const time = Float64Array.from({ length: 120 }, (_, index) => index);
const data = { time, value: time.map((x) => Math.sin(x / 10)) };
const definition = defineChart()({
  axes: [{ id: "time", dimension: "x" }, { id: "value", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{ id: "signal", type: "line", x: "time", y: "value", xAxis: "time", yAxis: "value",
    pane: "main", color: [0.1, 0.7, 0.4, 1], width: 3 }],
});

// Inline on purpose: neither the definition nor the request may start the work again.
function Streamed({ address }) {
  const stream = useWasmStream({ url: address }, { headers: async () => ({ "X-Key": "open" }) });
  const { data, loading, error } = stream;
  const [range, setRange] = useState();
  return h("div", null,
    h("output", { "aria-label": "Streamed" }, error?.message ?? data?.value.length + (loading ? " loading" : " done")),
    h("output", { "aria-label": "Streamed range" }, range ? range.join() : "all"),
    // A busy page answers later than the next frame.
    h(KvickChart, { stream, xRange: range, onXRangeChange: (next) => next ? setRange(next) : setTimeout(setRange, 100), definition: { ...definition }, "aria-label": "Streamed chart" }));
}

function Example() {
  const definitionAtom = useEditableDefinition(definition);
  const [, renderAgain] = useState(0);
  const [renderer, setRenderer] = useState();
  const [transferred, setTransferred] = useState(false);
  const packed = useMemo(() => transferred && {
    time,
    value: nullableNumericField([{ length: 120, presence: "all", values: data.value.slice() }], { transferOwnership: true }),
  }, [transferred]);
  // The inline handler changes on every render, as in most applications.
  const chart = useKvickChart({ definitionAtom, data: packed || data, renderer, onChartEvent: () => {} });
  const [finished, setFinished] = useState(false);
  const [address, setAddress] = useState(null);
  const button = (label, onClick) => h("button", { onClick }, label);
  return h("div", null,
    button("Append", () => chart.appendData({ time: [120], value: [0] })),
    button("Render again", () => renderAgain((count) => count + 1)),
    button("Replace definition", () => definitionAtom.set({
      ...definition, series: [{ ...definition.series[0], id: "replaced" }],
    })),
    button("Replace renderer", () => setRenderer(globalThis.createRenderer())),
    button("Default renderer", () => setRenderer(undefined)),
    button("Transfer data", () => setTransferred(true)),
    button("Finished chart", () => setFinished(true)),
    button("Stream", () => setAddress("/stream")),
    button("Empty stream", () => setAddress("/stream-empty")),
    button("Flaky stream", () => setAddress("/stream-flaky")),
    button("Later stream", () => setAddress("/stream-later")),
    button("Missing stream", () => setAddress("/stream-missing")),
    button("No stream", () => setAddress(null)),
    address && h(Streamed, { address }),
    finished && h(KvickChart, { data, definition, "aria-label": "Finished" }),
    h("output", { "aria-label": "Rows" }, chart.data.rowCount),
    h("output", { "aria-label": "Series" }, chart.model.definition.series.map((series) => series.id).join()),
    h(Chart.Root, { chart, style: { position: "relative", width: 640, height: 320 } },
      h(Chart.Surface, { "aria-label": "Signal", reveal: { mode: "initial" }, style: { position: "absolute", inset: 0, width: "100%", height: "100%" } }),
      h(Chart.Pane, { id: "main", style: { position: "relative", height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" } },
        h(Chart.Plot, { style: { width: "100%", height: "100%" } })),
      h(Chart.AxisTicks, { axisId: "time", paneId: "main" }),
      h(Chart.AxisTicks, { axisId: "value", paneId: "main" }),
      h(Chart.Status, null, ({ state, error }) => h("p", { "data-state": state, role: state === "error" ? "alert" : undefined },
        error?.message ?? state))));
}

function App() {
  const [visible, setVisible] = useState(true);
  return h("main", null,
    h("button", { onClick: () => setVisible(!visible) }, visible ? "Hide" : "Show"),
    h(Activity, { mode: visible ? "visible" : "hidden" }, h(Example)));
}
createRoot(document.getElementById("root")).render(h(App));
`);
}

function page(script) {
  return `<!doctype html><html lang="en"><head><link rel="icon" href="data:,"></head><body><div id="root"></div>${script}</body></html>\n`;
}

async function withDevServer(args, verify) {
  const child = spawn(process.execPath, [...args, "--host", "127.0.0.1", "--port", "0"], {
    cwd: fixtureRoot, env: { ...process.env, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = new Promise((resolveExit) => child.once("exit", resolveExit));
  try {
    const url = await new Promise((resolveUrl, reject) => {
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
        if (match) resolveUrl(match[0]);
      });
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`The development server exited with ${code}.\n${output}`)));
    });
    await verify(url);
  } finally {
    child.kill("SIGTERM");
    await exited;
  }
}

/** A plain file server that does not know the WASM content type. */
async function withStaticServer(directory, verify) {
  let release;
  let flaky = false;
  const released = new Promise((resolveRelease) => { release = resolveRelease; });
  const streams = {
    "/stream": () => {
      let chunks = 0;
      const time = Array.from({ length: 2000 }, (_, index) => index);
      return columnsResponse({ time, value: time.map((x) => x % 7) }, { batchSize: 1000 }).body.pipeThrough(new TransformStream({
        async transform(chunk, controller) {
          // The header and the first batch go out at once.
          if (++chunks > 2) await released;
          controller.enqueue(chunk);
        },
      }));
    },
    // Even steps, so no values are sent for either column.
    "/stream-flaky": () => columnsResponse({ time: [0, 1, 2], value: [2, 4, 6] }).body,
    "/stream-later": () => columnsResponse({ time: [5000, 5001, 5002], value: [1, 3, 2] }).body,
    "/stream-empty": () => columnsResponse({ time: [], value: [] }).body,
  };
  const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
  const server = createServer(async (request, response) => {
    const { pathname, search } = new URL(request.url, "http://localhost");
    if (pathname === "/release") return void response.end(release());
    if (pathname.startsWith("/stream") && request.headers["x-key"] !== "open") return void response.writeHead(401).end();
    // The first try fails.
    if (pathname === "/stream-flaky" && !flaky) {
      flaky = true;
      return void response.writeHead(503).end();
    }
    if (streams[pathname]) return void Readable.fromWeb(streams[pathname]()).pipe(response);
    const path = join(fixtureRoot, directory, pathname.endsWith("/") ? "index.html" : pathname);
    try {
      const body = await readFile(path);
      response.writeHead(200, {
        "Content-Type": types[extname(path)] ?? "application/octet-stream",
        ...(search === "?csp" ? { "Content-Security-Policy": "worker-src 'none'" } : {}),
      }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  try {
    await verify(`http://127.0.0.1:${server.address().port}/`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
  }
}

function run(command, args, cwd = fixtureRoot) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolveRun();
      else reject(new Error(`${command} exited with ${signal ?? code}`));
    });
  });
}
