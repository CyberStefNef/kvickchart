// Compares the work of the chart engine with the last release, in instructions instead of time.
// A count is the same on a busy computer and on a free CI runner. It needs valgrind.
// node scripts/bench-engine.mjs [git ref to compare with]
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const LIMIT = 1.03;
const MARKS = ["line", "area", "bar", "stacked", "horizontal", "candlestick", "ohlc", "errorbar", "boxplot", "interval", "heatmap", "scatter"];
const root = resolve(import.meta.dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 2 ** 30 }).trim();
const base = process.argv[2] ?? git("describe", "--tags", "--match", "v[0-9]*", "--abbrev=0");
const temporary = mkdtempSync(join(tmpdir(), "kvickchart-bench-"));

function build(directory) {
  const messages = execFileSync("cargo", ["test", "--profile", "wasm", "--locked", "--lib", "--no-run", "-p", "kvickchart", "--message-format=json"], {
    cwd: directory,
    encoding: "utf8",
    maxBuffer: 2 ** 30,
    stdio: ["ignore", "pipe", "inherit"],
    // Each version is built with its own settings for the published engine, so that a smaller but
    // slower build shows. Callgrind finds the benchmark by its name, which `strip` would remove.
    // Both versions share their compiled dependencies.
    env: { ...process.env, CARGO_PROFILE_WASM_STRIP: "none", CARGO_TARGET_DIR: resolve(root, "target/bench") },
  });
  const program = messages.split("\n").filter(Boolean).map((line) => JSON.parse(line))
    .findLast((message) => message.executable)?.executable;
  // The next build may replace the file.
  const copy = join(temporary, `engine-${directory === root ? "now" : "base"}`);
  copyFileSync(program, copy);
  return copy;
}

async function instructions(program, mark) {
  const { stdout, stderr } = await promisify(execFile)("valgrind", [
    "--tool=callgrind", `--callgrind-out-file=${program}-${mark}.out`,
    // Counts only what the benchmark passes to `time`, not how it makes the data.
    "--collect-atstart=no", "--toggle-collect=*native_scene_bench::time*",
    program, "--ignored", "--exact", "native_scene_bench::scene_of_every_mark", "--test-threads=1",
  ], { env: { ...process.env, MARK: mark, ROWS: process.env.ROWS ?? "50000" }, maxBuffer: 2 ** 26 });
  const count = Number(stderr.match(/Collected : (\d+)/)?.[1]);
  if (!count) throw new Error(`${mark}: nothing was counted.\n${stdout}\n${stderr}`);
  return count;
}

try {
  const old = join(temporary, "base");
  execFileSync("git", ["worktree", "add", "--detach", old, base], { cwd: root, stdio: "ignore" });
  // The same benchmark has to run in both versions.
  copyFileSync(resolve(root, "src/native_scene_bench.rs"), join(old, "src/native_scene_bench.rs"));
  const programs = [build(old), build(root)];

  const jobs = MARKS.flatMap((mark) => programs.map((program) => ({ mark, program })));
  const counts = new Map(MARKS.map((mark) => [mark, []]));
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      counts.get(job.mark)[programs.indexOf(job.program)] = await instructions(job.program, job.mark);
    }
  }));

  const millions = (count) => (count / 1e6).toFixed(1);
  const rows = [...counts].map(([mark, [before, now]]) => ({ mark, before, now, ratio: now / before }));
  const table = [
    `### Engine work compared with ${base}`, "",
    "| Chart | Before | Now | Change |", "| --- | ---: | ---: | ---: |",
    ...rows.map(({ mark, before, now, ratio }) =>
      `| ${mark} | ${millions(before)} M | ${millions(now)} M | ${((ratio - 1) * 100).toFixed(1)}%${ratio > LIMIT ? " ❌" : ""} |`),
    "", `Instructions to prepare and draw 50,000 rows. Fails above +${Math.round((LIMIT - 1) * 100)}%.`, "",
  ].join("\n");
  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  if (rows.some(({ ratio }) => ratio > LIMIT)) process.exitCode = 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
  execFileSync("git", ["worktree", "prune"], { cwd: root });
}
