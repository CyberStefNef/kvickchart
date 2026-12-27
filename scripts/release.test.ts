import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vite-plus/test";
import { readRelease, planPublication, waitForDownload } from "./release.mjs";

const packages = ["core", "wasm-renderer", "react"].map(name => ({
  name: `@kvickchart/${name}`, version: "0.1.0-alpha.1", file: `${name}.tgz`,
  integrity: `sha512-${createHash("sha512").update(name).digest("base64")}`,
}));

test("retained tarballs must match their recorded integrity and linked versions", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kvick-release-test-"));
  try {
    await writeFile(join(directory, "release.json"), JSON.stringify({ version: packages[0].version, packages }));
    for (const pkg of packages) await writeFile(join(directory, pkg.file), pkg.name.split("/")[1]);
    await expect(readRelease(directory)).resolves.toHaveProperty("packages", packages);
    await writeFile(join(directory, "react.tgz"), "different build");
    await expect(readRelease(directory)).rejects.toThrow("integrity mismatch");
    await writeFile(join(directory, "release.json"), JSON.stringify({ version: "other", packages }));
    await expect(readRelease(directory)).rejects.toThrow("Invalid release package manifest");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("partial publication skips matching packages and plans only missing ones", async () => {
  const lookup = vi.fn()
    .mockResolvedValueOnce(Response.json({ dist: { integrity: packages[0].integrity } }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(planPublication({ packages }, lookup)).resolves.toEqual(packages.slice(1));
  expect(lookup).toHaveBeenCalledTimes(3);
});

test("recovery refuses differing artifacts and registry failures before publication", async () => {
  const lookup = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ dist: { integrity: "other" } }));
  await expect(planPublication({ packages }, lookup)).rejects.toThrow("different contents");
  await expect(planPublication({ packages }, async () => new Response(null, { status: 503 }))).rejects.toThrow("Registry lookup failed");
});

test("publication waits until npm lists a version and serves its file", async () => {
  const [pkg] = packages;
  const listed = () => Response.json({ versions: { [pkg.version]: { dist: { tarball: "https://registry.example/core.tgz" } } } });
  const lookup = vi.fn()
    .mockResolvedValueOnce(Response.json({ versions: {} }))
    .mockRejectedValueOnce(new Error("connection reset"))
    .mockResolvedValueOnce(listed()).mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(listed()).mockResolvedValueOnce(new Response("core"));
  await waitForDownload(pkg, { lookup, delay: 0 });
  expect(lookup).toHaveBeenCalledTimes(6);
  expect(lookup).toHaveBeenLastCalledWith("https://registry.example/core.tgz");

  const never = async (url: string) => url.endsWith(".tgz") ? new Response(null, { status: 404 }) : listed();
  await expect(waitForDownload(pkg, { lookup: never, attempts: 2, delay: 0 })).rejects.toThrow("the file returned 404");
  const other = async (url: string) => url.endsWith(".tgz") ? new Response("other") : listed();
  await expect(waitForDownload(pkg, { lookup: other, delay: 0 })).rejects.toThrow("different contents");
});

test("publication rejects a dirty checkout before contacting npm", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kvick-release-test-"));
  try {
    await writeFile(join(directory, "release.json"), JSON.stringify({
      version: packages[0].version, packages, commit: "release-commit", dirty: false,
    }));
    for (const pkg of packages) await writeFile(join(directory, pkg.file), pkg.name.split("/")[1]);
    const preload = join(directory, "preload.mjs");
    await writeFile(preload, `
      import childProcess from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      childProcess.execFileSync = (command, args) => {
        if (command === "git" && args[0] === "rev-parse") return "release-commit\\n";
        if (command === "git" && args[0] === "status") return " M packages/core/src/data.ts\\n";
        throw new Error("Unexpected command: " + command);
      };
      syncBuiltinESMExports();
      globalThis.fetch = async () => { throw new Error("Contacted npm from a dirty checkout"); };
    `);
    const result = spawnSync(process.execPath, [
      "--import", preload, fileURLToPath(new URL("./release.mjs", import.meta.url)), "publish", directory,
    ], { encoding: "utf8", timeout: 10_000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Publication requires artifacts from this exact clean release commit");
    expect(result.stderr).not.toContain("Contacted npm");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
