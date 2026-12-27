#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { createHash } from "node:crypto";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
const root = resolve(import.meta.dirname, "..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    case: { type: "string" },
    "stream-file": { type: "string" },
    project: { type: "string", default: "correctness" },
    repeat: { type: "string", default: "1" },
    grep: { type: "string" },
    output: { type: "string" },
    headed: { type: "boolean" },
    profile: { type: "boolean" },
    video: { type: "boolean" },
  },
});
const command = positionals[0] ?? "test";
if (!["test", "import"].includes(command))
  throw new Error(
    "Usage: replay.mjs test [--case file --project correctness|performance --repeat N --grep text --headed --profile --video --output dir] | import file",
  );
function run(file, args, env = {}) {
  const r = spawnSync(file, args, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status ?? 1);
}
run(process.execPath, ["node_modules/typescript/bin/tsc", "-b", "packages/react"]);
run(process.execPath, ["packages/wasm-renderer/scripts/copy-generated.mjs"]);
const { parseReplay, stringifyReplay } = await import("../tests/replay/support/case.ts");
if (command === "import") {
  if (!positionals[1]) throw new Error("Provide a recording to import");
  const source = resolve(positionals[1]),
    replay = parseReplay(await readFile(source, "utf8"));
  const target = resolve(root, "tests/replay/cases", `${replay.id}.replay.json`);
  await writeFile(target, stringifyReplay(replay), { flag: "wx" });
  console.log(
    `Added ${target}. Observations are evidence; edit phase.expect to express the regression you want to prevent.`,
  );
} else {
  if (!["correctness", "performance"].includes(values.project))
    throw new Error("Unknown replay project");
  if (!/^\d+$/.test(values.repeat) || +values.repeat < 1)
    throw new Error("--repeat must be a positive integer");
  const casePaths = values.case ? [resolve(values.case)] :
    (await readdir(resolve(root, "tests/replay/cases")))
      .filter(name => name.endsWith(".replay.json"))
      .map(name => resolve(root, "tests/replay/cases", name));
  const videoSize = { width: 1, height: 1 };
  for (const path of casePaths) {
    const replay = parseReplay(await readFile(path, "utf8"));
    videoSize.width = Math.max(videoSize.width, replay.viewport.width);
    videoSize.height = Math.max(videoSize.height, replay.viewport.height);
  }
  run(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tests/replay/tsconfig.json"]);
  const { build } = await import("vite");
  await build({ configFile: resolve(root, "tests/replay/vite.config.mjs"), logLevel: "warn" });
  const hash = createHash("sha256");
  for (const name of (await readdir(resolve(root, "tests/replay/dist/assets"))).sort())
    hash.update(await readFile(resolve(root, "tests/replay/dist/assets", name)));
  const server = createServer();
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  const port = server.address().port;
  await new Promise((ok) => server.close(ok));
  run(
    process.execPath,
    [
      "node_modules/@playwright/test/cli.js",
      "test",
      "--config",
      "tests/replay/playwright.config.ts",
      // Frame times need the computer for themselves.
      ...(values.project === "performance" ? ["--workers=1"] : []),
      "--project",
      values.project,
      "--repeat-each",
      values.repeat,
      ...(values.grep ? ["--grep", values.grep] : []),
    ],
    {
      REPLAY_BUILD_HASH: hash.digest("hex"),
      REPLAY_PORT: String(port),
      REPLAY_STREAM_FILE: values["stream-file"] ? resolve(values["stream-file"]) : "",
      REPLAY_CASE: values.case ? resolve(values.case) : "",
      REPLAY_OUTPUT: values.output ? resolve(values.output) : resolve(root, "tests/replay/results"),
      REPLAY_HEADED: values.headed ? "1" : "0",
      REPLAY_PROFILE: values.profile ? "1" : "0",
      REPLAY_VIDEO: values.video ? "1" : "0",
      REPLAY_VIDEO_SIZE: JSON.stringify(videoSize),
    },
  );
}
