import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
const root = resolve(import.meta.dirname, "dist");
createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/source.columns" && process.env.REPLAY_STREAM_FILE) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", "application/vnd.kvickchart.columns");
      const source = createReadStream(process.env.REPLAY_STREAM_FILE);
      source.on("error", () => res.destroy());
      res.on("close", () => source.destroy());
      source.pipe(res);
      return;
    }
    const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(root + "/")) return res.writeHead(403).end();
    res.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".wasm": "application/wasm",
        ".css": "text/css",
      }[extname(file)] || "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
}).listen(Number(process.argv[2]), "127.0.0.1");
