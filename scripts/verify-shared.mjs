// What verify-registry-consumer.mjs and verify-bundlers.mjs share. Both install the packed npm
// packages into a folder of their own and look at the chart in a browser.
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { readRelease } from "./release.mjs";

/** The npm packages and where to install them from: a packed release, or tarballs made now in `fixture`. */
export async function packedPackages(release, fixture) {
  if (!release) execFileSync(process.execPath, [resolve(import.meta.dirname, "release.mjs"), "pack", fixture], { stdio: "inherit" });
  const directory = resolve(import.meta.dirname, "..", release ?? fixture);
  const { packages } = await readRelease(directory);
  return packages.map(({ name, file }) => ({ name, address: `file:${resolve(directory, file)}` }));
}

/** Starts a Vite server on a free port. */
export async function startVite(args, cwd) {
  const child = spawn(process.execPath, [...args, "--host", "127.0.0.1", "--port", "0"], {
    cwd, env: { ...process.env, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = new Promise((resolveExit) => child.once("exit", resolveExit));
  const origin = await new Promise((resolveOrigin, reject) => {
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) resolveOrigin(match[0]);
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`The Vite server exited with ${code}.\n${output}`)));
  });
  return {
    origin,
    async close() {
      child.kill("SIGTERM");
      await exited;
    },
  };
}

/** Waits until `painted(pixels, canvas)`, which runs in the page, accepts what the canvas shows. */
export function waitForPaint(page, painted, { selector = "canvas", timeout } = {}) {
  return page.waitForFunction(`(${(isPainted, selector) => {
    const canvas = document.querySelector(selector);
    if (!canvas?.width) return false;
    const context = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d");
    context.drawImage(canvas, 0, 0);
    return isPainted(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas);
  }})(${painted}, ${JSON.stringify(selector)})`, undefined, { timeout });
}
