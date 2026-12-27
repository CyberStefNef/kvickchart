import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const version = "0.2.131";
const builds = {
  "linux-x64": ["x86_64-unknown-linux-musl", "98086fb6ceb07d67906c476c7d1ea86fa1a0c6b8ccf5d1023acdaf7088fec862"],
  "linux-arm64": ["aarch64-unknown-linux-musl", "7fee020e871fe4dc66dbda572e7a12f3d7d8178e026f7f287802d0c44daf5b42"],
  "darwin-x64": ["x86_64-apple-darwin", "562673e35c0bb5932bcf1ee24596156ad6a4e061f6e8661aea9ad93751626dcf"],
  "darwin-arm64": ["aarch64-apple-darwin", "b3aa94863df5fda275ba85dd57b3efbe594adf3112d2c21b869d6621da964c0a"],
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
