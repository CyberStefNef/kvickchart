import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { checkVersions } from "./check-versions.mjs";
import { bindingGenerator } from "./wasm-bindgen.mjs";

const root = resolve(import.meta.dirname, "..");
const names = ["core", "wasm-renderer", "react"];
const sha512 = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: "utf8" });

export async function readRelease(directory) {
  const manifest = JSON.parse(await readFile(resolve(directory, "release.json"), "utf8"));
  if (manifest.packages?.length !== names.length) throw new Error("Expected three linked packages.");
  for (const [index, pkg] of manifest.packages.entries()) {
    if (pkg.name !== `@kvickchart/${names[index]}` || pkg.version !== manifest.version || basename(pkg.file) !== pkg.file)
      throw new Error("Invalid release package manifest.");
    const bytes = await readFile(resolve(directory, pkg.file));
    if (sha512(bytes) !== pkg.integrity) throw new Error(`Artifact integrity mismatch: ${pkg.name}`);
  }
  return manifest;
}

async function pack(directory) {
  const { path: _bindgenPath, ...bindgen } = await bindingGenerator();
  await mkdir(directory, { recursive: true });
  for (const file of await readdir(directory)) if (file.endsWith(".tgz")) await rm(resolve(directory, file));
  const packages = [];
  const version = checkVersions();
  for (const name of names) {
    const pkg = JSON.parse(await readFile(resolve(root, `packages/${name}/package.json`), "utf8"));
    const packed = JSON.parse(run("pnpm", ["--filter", pkg.name, "pack", "--ignore-scripts", "--json", "--pack-destination", directory]));
    packages.push({ name: pkg.name, version, file: basename(packed.filename), integrity: packed.integrity });
  }
  const manifest = {
    version,
    commit: run("git", ["rev-parse", "HEAD"]).trim(),
    dirty: Boolean(run("git", ["status", "--porcelain"]).trim()),
    toolchain: {
      node: process.version,
      pnpm: run("pnpm", ["--version"]).trim(),
      // Read from the file, because CI packs a finished WASM file on a machine without Rust.
      rust: /^channel = "(.+)"$/m.exec(await readFile(resolve(root, "rust-toolchain.toml"), "utf8"))[1],
      bindgen,
    },
    wasm: {
      defaultFeatures: false,
      // Published in two files, see scripts/wasm-split.mjs.
      ...Object.fromEntries(await Promise.all(["first", "rest"].map(async (name) =>
        [name, createHash("sha256").update(await readFile(resolve(root, `packages/wasm-renderer/src/generated/kvickchart_${name}.wasm`))).digest("hex")]))),
    },
    packages,
  };
  await writeFile(resolve(directory, "release.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await readRelease(directory);
  console.log(`Packed ${packages.length} packages at ${version} into ${directory}.`);
}

async function publish(directory) {
  const manifest = await readRelease(directory);
  if (manifest.dirty || manifest.commit !== run("git", ["rev-parse", "HEAD"]).trim() ||
      run("git", ["status", "--porcelain"]).trim())
    throw new Error("Publication requires artifacts from this exact clean release commit.");
  const tag = manifest.version.includes("-") ? "alpha" : "latest";
  const missing = await planPublication(manifest);
  // In dependency order, each one downloadable before the next that needs it.
  for (const pkg of manifest.packages) {
    if (missing.includes(pkg)) {
      // The debug log says why GitHub's OIDC token was not accepted. No npm token is configured.
      execFileSync("pnpm", ["publish", resolve(directory, pkg.file), "--ignore-scripts", "--no-git-checks", "--loglevel=debug",
        "--access", "public", "--tag", tag], { cwd: root, stdio: "inherit" });
    }
    await waitForDownload(pkg);
  }
}

// npm accepts a package minutes before it lists the version and serves its file.
export async function waitForDownload(pkg, { lookup = fetch, attempts = 80, delay = 15_000 } = {}) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await new Promise(done => setTimeout(done, delay));
    let bytes;
    try {
      const listing = await lookup(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}`);
      if (!listing.ok) { last = `the package list returned ${listing.status}`; continue; }
      const url = (await listing.json()).versions?.[pkg.version]?.dist.tarball;
      if (!url) { last = "the version is not listed"; continue; }
      const file = await lookup(url);
      if (!file.ok) { last = `the file returned ${file.status}`; continue; }
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (error) { last = error.message; continue; }
    if (sha512(bytes) !== pkg.integrity) throw new Error(`${pkg.name}@${pkg.version} downloads with different contents.`);
    console.log(`Available on npm: ${pkg.name}@${pkg.version}`);
    return;
  }
  throw new Error(`${pkg.name}@${pkg.version} is not available on npm yet: ${last}. Rerun this job once it is.`);
}

export async function planPublication(manifest, lookup = fetch) {
  // Check every existing package before publishing any missing package.
  const missing = [];
  for (const pkg of manifest.packages) {
    const response = await lookup(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${pkg.version}`);
    if (response.status === 404) { missing.push(pkg); continue; }
    if (!response.ok) throw new Error(`Registry lookup failed for ${pkg.name}: ${response.status}`);
    const existing = await response.json();
    if (existing.dist?.integrity !== pkg.integrity)
      throw new Error(`${pkg.name}@${pkg.version} already exists with different contents.`);
    console.log(`Already published with matching integrity: ${pkg.name}@${pkg.version}`);
  }
  return missing;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, output = ".release"] = process.argv.slice(2);
  const directory = resolve(root, output);
  if (command === "pack") await pack(directory);
  else if (command === "publish") await publish(directory);
  else throw new Error("Usage: node scripts/release.mjs pack|publish [artifact-directory]");
}
