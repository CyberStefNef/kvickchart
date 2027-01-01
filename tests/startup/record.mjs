// Records which functions of the engine ordinary charts call for their first picture and for hover,
// and writes their names to scripts/wasm-first.txt. Those go into the file that a chart waits for.
// Zoom, drag and the keyboard may need the second file, which follows right after the picture.
// Run it after larger changes to the engine: pnpm run record:wasm
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { functionNames, splitter } from "../../scripts/wasm-split.mjs";
import { assets, buildFixture, compress, launch, server } from "./harness.mjs";
import { observeWorker } from "./interaction.js";

const root = resolve(import.meta.dirname, "../..");
const list = resolve(root, "scripts/wasm-first.txt");
const folder = mkdtempSync(resolve(tmpdir(), "kvickchart-record-"));
const file = (name) => resolve(folder, name);
const env = { ...process.env, KVICKCHART_WASM: "", KVICKCHART_WASM_PROFILE: "wasm" };
function engine(names) {
  execFileSync("bash", ["scripts/package-wasm.sh"], { cwd: root, stdio: "inherit", env: { ...env, KVICKCHART_WASM_NAMES: names } });
  execFileSync(process.execPath, ["packages/wasm-renderer/scripts/copy-generated.mjs"], { cwd: root });
}

const browser = await launch();
try {
  engine(file("names.wasm"));
  const { wasm, names } = functionNames(readFileSync(file("names.wasm")));
  writeFileSync(file("whole.wasm"), wasm);
  execFileSync(await splitter(), ["--instrument", file("whole.wasm"), "-o", file("counting.wasm")]);
  await buildFixture("record", "record", {
    worker: {
      plugins: () => [{
        name: "record",
        transform(code, id) {
          if (!id.endsWith("/generated/kvickchart.js")) return;
          const changed = code.replace("WebAssembly.instantiate(module,", "instantiateTraining(module,");
          assert.notEqual(changed, code);
          return `import { instantiateTraining } from ${JSON.stringify(resolve(import.meta.dirname, "profile.js"))};\n${changed}`;
        },
      }],
    },
  });
  assets.set([...assets.keys()].find((url) => /kvickchart_first.*\.wasm$/.test(url)), compress(readFileSync(file("counting.wasm"))));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const used = new Set();
  const record = async (chart) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await page.addInitScript(observeWorker);
    await page.goto(`http://127.0.0.1:${server.address().port}/record/index.html`);
    await page.evaluate((chart) => { window.testChart = chart; }, chart);
    await page.evaluate(() => window.measure(100));
    const box = await page.locator("canvas").first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 6 });
    await page.locator('[role="tooltip"]').first().waitFor();
    const profile = Buffer.from(await page.evaluate(() => window.requestRenderer("profile")));
    // Eight bytes of checksum, then for each function when it was first called, or zero.
    assert.equal(profile.length, 8 + 4 * names.length);
    names.forEach((name, index) => profile.readUInt32LE(8 + 4 * index) && used.add(name));
    console.log(chart);
    const charts = await page.evaluate(() => window.charts);
    await page.close();
    return charts;
  };
  const [first, ...others] = await record("line");
  assert.equal(first, "line");
  while (others.length) await Promise.all(others.splice(0, 6).map(record));
  used.delete("");
  writeFileSync(list, `// Written by tests/startup/record.mjs\n${[...used].sort().join("\n")}\n`);
  // Leaves the published build behind.
  engine("");
} finally {
  await browser.close();
  server.close();
  rmSync(folder, { recursive: true, force: true });
}
