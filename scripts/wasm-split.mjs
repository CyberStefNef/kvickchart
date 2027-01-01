// Cuts the engine in two, so that a chart can draw before all of it has arrived. Nothing is left out
// and nothing exists twice: `first` has the functions that ordinary charts use, `rest` all others.
// Which ones those are is recorded from real charts by tests/startup/record.mjs.
// node scripts/wasm-split.mjs <folder with kvickchart_bg.wasm> [names of the first functions]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const version = "134.a";
// The archive has 120 MB of other tools on Linux, so only these files of it are kept.
const builds = {
  "linux-x64": ["x86_64-linux", "1d36402f83ccef82f7d53ed5cc4a1f55b73b4e9e141e469397cdcdc33d46f6dd", {
    "bin/wasm-split": "54118661854ac6a9f68a292d0a7a6b507938674c455840db012b119ccbbd4368",
  }],
  "linux-arm64": ["aarch64-linux", "9dee1c7735f4aaff2a18bd62b6087147f49dff66e709de436ffa7560a208c4df", {
    "bin/wasm-split": "70a0ed673684c5ad166087d932b0e10f523984cb32a150c0d32cd033b9e12021",
  }],
  "darwin-x64": ["x86_64-macos", "d79456af91d338282f04bce729445c84da569442b91fb1f0eab2c94175ed99ac", {
    "bin/wasm-split": "e93f63c5a9bb520996d0f945a4b5fc287d1c523359dcc07fa49f372d3620da61",
    "lib/libbinaryen.dylib": "3cb068229109eb5a8eeaa321e0147c6510a43d3f18b55928df5fcb4ca2bf5a32",
  }],
  "darwin-arm64": ["arm64-macos", "59b85a599916ea2956cf2cd83d7daf26911b3aa695c2102bb1daf39b818d732c", {
    "bin/wasm-split": "16b9ff38c593cc089fda9788a9fbdd5e14c30a86bdf6e882a4021c42daa5ee71",
    "lib/libbinaryen.dylib": "72c706038cbc5001249f9a1e3e2e2f660c1ff818c64cb2dc7d05a334ee5cea1a",
  }],
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Binaryen's splitter, downloaded once and checked on every use. */
export async function splitter() {
  const build = builds[`${process.platform}-${process.arch}`];
  if (!build) throw new Error("Build WASM on Linux or macOS (x64 or arm64).");
  const [target, archiveSha256, files] = build;
  const name = `binaryen-version_${version}`;
  const directory = resolve(process.env.XDG_CACHE_HOME || resolve(homedir(), ".cache"), "kvickchart", `${name}-${target}`);
  const intact = async (file) => sha256(await readFile(resolve(directory, file)).catch(() => "")) === files[file];
  const missing = [];
  for (const file of Object.keys(files)) if (!(await intact(file))) missing.push(file);
  if (missing.length) {
    const response = await fetch(`https://github.com/WebAssembly/binaryen/releases/download/version_${version}/${name}-${target}.tar.gz`);
    if (!response.ok) throw new Error(`Downloading Binaryen failed: ${response.status}`);
    const archive = Buffer.from(await response.arrayBuffer());
    if (sha256(archive) !== archiveSha256) throw new Error("Binaryen archive checksum mismatch");
    for (const file of missing) {
      const path = resolve(directory, file);
      await mkdir(dirname(path), { recursive: true });
      const bytes = execFileSync("tar", ["-xzOf", "-", `${name}/${file}`], { input: archive, maxBuffer: 64 * 1024 * 1024 });
      await writeFile(`${path}.${process.pid}`, bytes, { mode: 0o755 });
      await rename(`${path}.${process.pid}`, path);
      if (!(await intact(file))) throw new Error(`Binaryen checksum mismatch: ${file}`);
    }
  }
  return resolve(directory, "bin/wasm-split");
}

/** A module without its function names, and those names in the order of the functions in the file. */
export function functionNames(bytes) {
  let offset = 8;
  const number = () => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = bytes.readUInt8(offset++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error("Invalid number in a WASM file");
  };
  const text = () => {
    const length = number();
    offset += length;
    return bytes.toString("utf8", offset - length, offset);
  };
  const parts = [bytes.subarray(0, 8)];
  const names = new Map();
  let count = 0;
  while (offset < bytes.length) {
    const start = offset;
    const id = number();
    const length = number();
    const end = offset + length;
    if (id === 3) count = number();
    if (id === 0 && text() === "name") {
      while (offset < end) {
        const kind = number();
        const size = number();
        const next = offset + size;
        if (kind === 1) for (let left = number(); left--;) names.set(number(), text());
        offset = next;
      }
    } else parts.push(bytes.subarray(start, end));
    offset = end;
  }
  const wasm = Buffer.concat(parts);
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(wasm)).filter(({ kind }) => kind === "function").length;
  return {
    wasm,
    // The hash of a crate changes with its version and with the compiler.
    names: Array.from({ length: count }, (_, index) => (names.get(imports + index) ?? "").replace(/\[[0-9a-f]{1,16}\]/g, "")),
  };
}

export async function split(wasm, names, first) {
  const wanted = new Set(first);
  // Without names in the file, Binaryen calls a function by its position.
  const keep = names.flatMap((name, index) => (wanted.has(name) ? [index] : []));
  if (keep.length < wanted.size * 0.8) {
    throw new Error(`Only about ${keep.length} of ${wanted.size} recorded functions are in the engine. Record them again: pnpm run record:wasm`);
  }
  const folder = await mkdtemp(resolve(tmpdir(), "kvickchart-split-"));
  try {
    const [whole, list, one, two] = ["whole.wasm", "list", "first.wasm", "rest.wasm"].map((name) => resolve(folder, name));
    await writeFile(whole, wasm);
    await writeFile(list, keep.join("\n"));
    execFileSync(await splitter(), [whole, `--keep-funcs=@${list}`, "-o1", one, "-o2", two], { stdio: ["ignore", "ignore", "inherit"] });
    return { first: await readFile(one), rest: await readFile(two) };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , folder, list] = process.argv;
  const file = (name) => resolve(folder, `kvickchart_${name}.wasm`);
  const { wasm, names } = functionNames(await readFile(file("bg")));
  // Without a list the first file is the whole engine, and the second an empty module.
  const parts = list
    ? await split(wasm, names, (await readFile(list, "utf8")).split("\n").filter((line) => line && !line.startsWith("//")))
    : { first: wasm, rest: wasm.subarray(0, 8) };
  await writeFile(file("bg"), wasm);
  await writeFile(file("first"), parts.first);
  await writeFile(file("rest"), parts.rest);
}
