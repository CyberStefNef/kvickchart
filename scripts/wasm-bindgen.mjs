import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const version = "0.2.122";
const builds = {
  "linux-x64": ["x86_64-unknown-linux-musl", "122a3fe2ea9c6e3e89b50e42dd1a346e499f3f65a54aae0b4eaeb658139d1e0e"],
  "linux-arm64": ["aarch64-unknown-linux-musl", "b1dfe472af0ee12cda087a0b28985df3b517415d9ae467cbcf851231bce856db"],
  "darwin-x64": ["x86_64-apple-darwin", "cb500a6b249c20474bbdd86d4d8d593fa65c9e5dbd56abb1ae7ee48c08390a11"],
  "darwin-arm64": ["aarch64-apple-darwin", "36beadc86c5c02c511a152e8fc2c63850646887e97dc94ae04553640f839e808"],
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function bindingGenerator() {
  const build = builds[`${process.platform}-${process.arch}`];
  if (!build) throw new Error("Build WASM on Linux or macOS (x64 or arm64).");
  const [target, archiveSha256] = build;
  const name = `wasm-bindgen-${version}-${target}`;
  const directory = resolve(process.env.XDG_CACHE_HOME || resolve(homedir(), ".cache"), "kvickchart", name);
  await mkdir(directory, { recursive: true });
  const archive = resolve(directory, "release.tar.gz");
  let bytes;
  try { bytes = await readFile(archive); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!bytes) {
    const response = await fetch(`https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${version}/${name}.tar.gz`);
    if (!response.ok) throw new Error(`Downloading wasm-bindgen failed: ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (sha256(bytes) !== archiveSha256) throw new Error(`wasm-bindgen archive checksum mismatch: ${archive}`);
  const temporary = `${archive}.${process.pid}`;
  await writeFile(temporary, bytes);
  await rename(temporary, archive);
  // Extract the executable from the verified archive on every invocation.
  const executable = execFileSync("tar", ["-xzOf", archive, `${name}/wasm-bindgen`], { maxBuffer: 32 * 1024 * 1024 });
  const path = resolve(directory, "wasm-bindgen");
  await writeFile(`${path}.${process.pid}`, executable, { mode: 0o755 });
  await rename(`${path}.${process.pid}`, path);
  return { path, version, target, archiveSha256, binarySha256: sha256(executable) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log((await bindingGenerator()).path);
}
