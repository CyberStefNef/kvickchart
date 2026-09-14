import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { cp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const directory = resolve(root, "apps/site/dist/client");
const base = "/kvickchart/";
if (!process.argv.includes("--skip-build")) {
  execFileSync("npm", ["run", "build:site"], { cwd: root, stdio: "inherit", env: {
    ...process.env, KVICKCHART_SITE_BASE_PATH: base,
    KVICKCHART_DOCS_ORIGIN: "https://cyberstefnef.github.io",
  } });
}
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".md": "text/markdown", ".svg": "image/svg+xml" };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    assert(pathname.startsWith(base));
    let file = resolve(directory, pathname.slice(base.length));
    assert(file === directory || file.startsWith(directory + sep));
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    const bytes = await readFile(file);
    response.writeHead(200, { "content-type": types[extname(file)] ?? (pathname.startsWith(`${base}api/`) ? "application/json" : "application/octet-stream") });
    response.end(bytes);
  } catch { response.writeHead(404); response.end("Not found"); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const failures = [];
  const loaded = [];
  page.on("pageerror", error => failures.push(error.message));
  page.on("response", response => {
    if (response.url().startsWith(origin)) {
      if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
      loaded.push(response.url());
    }
  });
  await page.goto(`${origin}${base}docs/components`);
  await page.getByRole("searchbox", { name: "Find a chart" }).fill("line");
  await page.evaluate(() => { window.__pagesNavigation = true; });
  await page.getByRole("link", { name: /^Chart block Line/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Line", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.__pagesNavigation), true, "Documentation must navigate without a page reload");
  await expect(page.frameLocator("iframe").locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered", { timeout: 30000 });
  await expect(page.getByRole("link", { name: "Download registry item" })).toHaveAttribute("href", `${base}r/kvick-chart-line.json`);
  await page.getByRole("button", { name: "Search documentation" }).click();
  await page.getByPlaceholder("Search documentation").fill("streaming");
  await expect(page.getByRole("option", { name: /Updating and streaming/ })).toBeVisible();
  await page.getByRole("option", { name: /Updating and streaming/ }).click();
  await expect(page).toHaveURL(/\/kvickchart\/docs\/data\/updating-streaming/);
  await page.goto(`${origin}${base}docs/components/remote`);
  await expect(page.frameLocator("iframe").locator('[data-slot="kvick-chart"]')).toHaveAttribute("data-render-status", "rendered", { timeout: 30000 });
  await page.goto(`${origin}${base}docs/data/updating-streaming`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Updating and streaming" })).toBeVisible();
  for (const path of ["llms.txt", "llms-full.txt", "api/docs", "docs/components/line.md", "r/kvick-chart-line.json"]) {
    const response = await fetch(`${origin}${base}${path}`);
    assert(response.ok, path);
    const text = await response.text();
    assert(text.includes(path.endsWith(".json") ? "@kvickchart/react@" : "/kvickchart/"), path);
  }
  assert(loaded.some(url => url.includes(".wasm")), "The preview must load its WASM asset");
  assert(loaded.some(url => /worker.*\.js/.test(url)), "The preview must load its worker asset");
  assert(!loaded.some(url => url.includes("_serverFn")), "Static navigation must not call a server function");
  assert.deepEqual(failures, []);
  await rm(resolve(root, ".release/site"), { recursive: true, force: true });
  await cp(directory, resolve(root, ".release/site"), { recursive: true });
  await writeFile(resolve(root, ".release/site/.nojekyll"), "");
  console.log("GitHub Pages: static navigation, search, deep links, registry, Markdown, and worker/WASM preview passed.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
