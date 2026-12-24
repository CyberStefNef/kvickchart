import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { cp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

/** Builds the site for its GitHub Pages address, serves it like Pages does, and checks it. */

const root = resolve(import.meta.dirname, "..");
const directory = resolve(root, "apps/site/dist");
const base = "/kvickchart/";
if (!process.argv.includes("--skip-build")) {
  execFileSync("npm", ["run", "build:site"], {
    cwd: root, stdio: "inherit", env: { ...process.env, KVICKCHART_SITE_BASE_PATH: base },
  });
}
const types = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".wasm": "application/wasm", ".md": "text/markdown", ".svg": "image/svg+xml", ".txt": "text/plain",
};
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    assert(pathname.startsWith(base));
    let file = resolve(directory, pathname.slice(base.length));
    assert(file === directory || file.startsWith(directory + sep));
    if ((await stat(file)).isDirectory()) {
      if (!pathname.endsWith("/")) {
        response.writeHead(301, { location: `${pathname}/` });
        response.end();
        return;
      }
      file = resolve(file, "index.html");
    }
    const bytes = await readFile(file);
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    response.end(bytes);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const failures = [];
  const loaded = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("response", (response) => {
    if (!response.url().startsWith(origin)) return;
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
    loaded.push(response.url());
  });
  await page.goto(`${origin}${base}`);
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Get started" })).toBeVisible();

  await page.getByRole("button", { name: /^Search/ }).click();
  await page.getByRole("searchbox", { name: "Search" }).fill("remote signal");
  await page.locator(".search li a").first().click();
  await expect(page).toHaveURL(`${origin}${base}docs/charts/#remote-signal`);
  // The remote chart needs the worker, the WASM file, and a data file below the base path.
  const chart = page.locator('[data-block="remote"] [data-slot="kvick-chart"]');
  await expect(chart).toHaveAttribute("data-render-status", "rendered", { timeout: 30_000 });

  // Published packages link to the old addresses.
  await page.goto(`${origin}${base}docs/components/candlestick`);
  await expect(page).toHaveURL(`${origin}${base}docs/charts/#candlestick`);

  for (const path of ["llms.txt", "llms-full.txt", "docs/charts/index.md", "r/kvick-chart-line.json"]) {
    const response = await fetch(`${origin}${base}${path}`);
    assert(response.ok, path);
    assert((await response.text()).includes(path.endsWith(".json") ? "@kvickchart/react@" : "/kvickchart/"), path);
  }
  assert((await readFile(resolve(directory, "404.html"), "utf8")).includes(`href="${base}`), "404.html must work at any depth");
  assert(loaded.some((url) => url.includes(".wasm")), "The chart must load its WASM file");
  assert(loaded.some((url) => /worker.*\.js/.test(url)), "The chart must load its worker");
  assert.deepEqual(failures, []);
  await rm(resolve(root, ".release/site"), { recursive: true, force: true });
  await cp(directory, resolve(root, ".release/site"), { recursive: true });
  await writeFile(resolve(root, ".release/site/.nojekyll"), "");
  console.log("GitHub Pages: links, search, redirects, registry, Markdown, and a live chart work below the base path.");
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
