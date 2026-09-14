import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { bindingGenerator } from "./wasm-bindgen.mjs";

const root = resolve(import.meta.dirname, "..");
const names = ["core", "wasm-renderer", "react"];
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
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
  const packages = [];
  let version;
  for (const name of names) {
    const pkg = JSON.parse(await readFile(resolve(root, `packages/${name}/package.json`), "utf8"));
    version ??= pkg.version;
    if (pkg.version !== version) throw new Error("Release versions must match.");
    for (const [dependency, required] of Object.entries(pkg.dependencies ?? {})) {
      if (dependency.startsWith("@kvickchart/") && required !== version)
        throw new Error(`${pkg.name} must depend on ${dependency}@${version}.`);
    }
    const [packed] = JSON.parse(run(npm, ["pack", "--workspace", pkg.name, "--ignore-scripts", "--json", "--pack-destination", directory]));
    packages.push({ name: pkg.name, version, file: packed.filename, integrity: packed.integrity });
  }
  const manifest = {
    version,
    commit: run("git", ["rev-parse", "HEAD"]).trim(),
    dirty: Boolean(run("git", ["status", "--porcelain"]).trim()),
    toolchain: {
      node: process.version,
      npm: run(npm, ["--version"]).trim(),
      rust: run("rustc", ["--version"]).trim(),
      bindgen,
    },
    wasm: {
      profile: "release", defaultFeatures: false, binaryen: false,
      sha256: createHash("sha256").update(await readFile(resolve(root, "packages/wasm-renderer/src/generated/kvickchart_bg.wasm"))).digest("hex"),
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
  for (const pkg of missing) {
    execFileSync(npm, ["publish", resolve(directory, pkg.file), "--ignore-scripts", "--access", "public", "--tag", tag], { cwd: root, stdio: "inherit" });
  }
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
  else if (command === "check") { await readRelease(directory); console.log("Release artifact integrity verified."); }
  else if (command === "publish") await publish(directory);
  else throw new Error("Usage: node scripts/release.mjs pack|check|publish [artifact-directory]");
}
