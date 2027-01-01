// Compares the first chart of this build with the last release on npm and with other libraries.
// node tests/startup/run.mjs [control release recharts tanstack uplot chartjs]
// "control" is this build again. What those two differ by is the noise of the computer.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assets, buildFixture, encoding, launch, percentile, server } from "./harness.mjs";
import { interval } from "./statistics.mjs";

const runs = Number(process.env.RUNS ?? 15);
const counts = (process.env.POINTS ?? "100,10000").split(",").map(Number);
// How much worse than the release this build may be.
const SIZE_LIMIT = 1.02;
const TIME_LIMIT = 1.05;

const others = process.argv.slice(2);
if (!others.length) others.push("control", "release", "recharts", "tanstack", "uplot", "chartjs");
const names = ["kvickchart", ...others];

async function buildRelease() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "kvickchart-release-")));
  try {
    execFileSync("npm", ["install", "--prefix", folder, "--ignore-scripts", "--no-audit", "--no-fund", `@kvickchart/react@${process.env.RELEASE ?? "latest"}`], { stdio: ["ignore", "ignore", "inherit"] });
    await buildFixture("release", "kvickchart", {
      resolve: { dedupe: ["react", "react-dom"] },
      plugins: [{
        name: "released-packages",
        enforce: "pre",
        async resolveId(source, importer) {
          if (!source.startsWith("@kvickchart/") || importer?.startsWith(folder)) return;
          // Vite looks in this repository instead if the importing file does not exist.
          const found = await this.resolve(source, join(folder, "package.json"), { skipSelf: true });
          if (!found?.id.startsWith(folder)) throw new Error(`${source} does not come from the release: ${found?.id}`);
          return found;
        },
      }],
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
for (const name of names) {
  if (name === "release") await buildRelease();
  else await buildFixture(name, name === "control" ? "kvickchart" : name);
}

const withTimeout = (page, run, argument) => Promise.race([
  page.evaluate(run, argument),
  new Promise((_, reject) => setTimeout(() => reject(new Error("The chart did not draw within a minute")), 60_000).unref()),
]);

async function measure(browser, name, count) {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  try {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.goto(`http://127.0.0.1:${server.address().port}/${name}/index.html`);
    // A second request for the same file is answered from the browser's cache.
    const files = new Set();
    page.on("request", (request) => files.add(new URL(request.url()).pathname));
    const sample = await withTimeout(page, (count) => window.measure(count), count);
    sample.second = await withTimeout(page, () => window.second());
    // By now a file that follows the first picture was requested too.
    sample.bytes = [...files].reduce((sum, file) => sum + (assets.get(file)?.length ?? 0), 0);
    if (errors.length) throw errors[0];
    if (process.env.DEBUG) console.log(name, sample);
    return sample;
  } finally {
    await page.close();
  }
}

const browser = await launch();
const lines = [];
let failed = false;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  lines.push("### First chart", "", `Chromium ${browser.version()}, ${runs} rounds, ${encoding}.`, "");
  for (const count of counts) {
    const samples = Object.fromEntries(names.map((name) => [name, []]));
    // The round before the first one only warms up the browser.
    for (let round = -1; round < runs; round++) {
      // Every round measures all of them, each time in another order. What slows the computer
      // down for a while then slows all of them down, and the ratio within a round stays.
      for (let i = 0; i < names.length; i++) {
        const name = names[(round + 1 + i) % names.length];
        const sample = await measure(browser, name, count);
        if (round >= 0) samples[name].push(sample);
      }
    }
    const median = (name, key) => percentile(samples[name].map((sample) => sample[key]), 0.5);
    lines.push(
      `**${count.toLocaleString("en")} points**`, "",
      "| | First chart | Second chart | Download | Time of this build |",
      "| --- | ---: | ---: | ---: | --- |",
    );
    const compare = (name) => interval(samples.kvickchart.map((sample, i) => sample.ready / samples[name][i].ready));
    const control = names.includes("control") && compare("control");
    const steady = !control || (control.low <= TIME_LIMIT && control.high >= 1 / TIME_LIMIT);
    for (const name of names) {
      const row = [name, `${median(name, "ready").toFixed(0)} ms`, `${median(name, "second").toFixed(0)} ms`, `${(median(name, "bytes") / 1000).toFixed(1)} kB`];
      if (name === "kvickchart") row.push("");
      else {
        const { low, middle, high } = compare(name);
        row.push(`${middle.toFixed(2)}× (${low.toFixed(2)} to ${high.toFixed(2)})`);
        if (name === "release") {
          const slower = steady && low > TIME_LIMIT;
          const larger = median("kvickchart", "bytes") / median(name, "bytes") > SIZE_LIMIT;
          if (slower) row[4] += " ❌ slower";
          if (larger) row[3] += " ❌ this build is larger";
          failed ||= slower || larger;
        }
      }
      lines.push(`| ${row.join(" | ")} |`);
    }
    lines.push("");
    if (!steady) lines.push("⚠️ The same build differs from itself here, so these times do not count.", "");
  }
  lines.push("The last column divides times of the same round. Its range holds the true value with 99% confidence.", "");
} finally {
  await browser.close();
  server.close();
}
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
if (failed) process.exitCode = 1;
