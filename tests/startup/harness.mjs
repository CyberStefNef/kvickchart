import { createServer } from "node:http";
import { resolve, extname } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { build } from "vite";

const root = import.meta.dirname;
const latency = Number(process.env.LATENCY_MS ?? 0);
export const assets = new Map();
export const encoding = process.env.ENCODING ?? "gzip";
if (!["gzip", "br"].includes(encoding)) throw new Error("Expected ENCODING=gzip or br");
export const compress = (data) =>
  encoding === "br" ? brotliCompressSync(data) : gzipSync(data, { level: 9 });
const types = {
  ".js": "text/javascript",
  ".html": "text/html",
  ".wasm": "application/wasm",
  ".css": "text/css",
};

// Each build has the same React shell. Building separately prevents Vite sharing
// dependencies between competitors, which would change the size of the first chart.
export async function buildFixture(name, fixture = name, { resolve: resolving, ...options } = {}) {
  const result = await build({
    root,
    configFile: false,
    logLevel: "error",
    base: `/${name}/`,
    resolve: { alias: { fixture: resolve(root, fixture + ".jsx") }, ...resolving },
    build: { write: false },
    ...options,
  });
  for (const file of result.output) {
    const body = compress(file.type === "chunk" ? file.code : file.source);
    assets.set(`/${name}/${file.fileName}`, body);
    if (process.env.DEBUG) console.log(file.fileName, body.length);
  }
}

// Only one browser context is measured at a time. Share a byte budget
// across chart JS, styles, worker and WASM, including the fallback request.
const bytesPerMs = Number(process.env.MBIT ?? 0) * 125;
const pending = [];
function sendChunk(deadline = performance.now()) {
  const { res, body } = pending[0];
  const end = Math.min(body.length, 8192);
  deadline += end / bytesPerMs;
  setTimeout(
    () => {
      pending.shift();
      if (!res.destroyed) {
        if (body.length === end) res.end(body);
        else {
          res.write(body.subarray(0, end));
          pending.push({ res, body: body.subarray(end) });
        }
      }
      if (pending.length) sendChunk(deadline);
    },
    Math.max(1, deadline - performance.now()),
  );
}

export const server = createServer((req, res) => {
  const body = assets.get(req.url);
  if (!body) return res.writeHead(404).end();
  const send = () => {
    res.writeHead(200, {
      "Content-Type": types[extname(req.url)],
      "Content-Encoding": encoding,
      "Cache-Control": "public, max-age=3600",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    });
    if (!bytesPerMs) return res.end(body);
    pending.push({ res, body });
    if (pending.length === 1) sendChunk();
  };
  if (latency) setTimeout(send, latency);
  else send();
});

export function percentile(samples, fraction) {
  const sorted = [...samples].sort((a, b) => a - b);
  return +sorted[Math.ceil(fraction * sorted.length) - 1].toFixed(2);
}

export const launch = () =>
  chromium.launch({
    channel: "chromium",
    args: [
      "--enable-features=ForceEagerMeasureMemory",
      ...(process.env.KVICKCHART_TEST_GPU === "1"
        ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"]
        : []),
    ],
  });
