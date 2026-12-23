import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { resolve } from "node:path";

const workspaceRoot = resolve(import.meta.dirname, "..");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const cargoCommand = process.platform === "win32" ? "cargo.exe" : "cargo";
const browserTestPort = String(await availablePort());

const steps = [
  { rust: true, label: "Verify generated WASM", command: npmCommand, args: ["run", "check:wasm"] },
  {
    label: "Build workspace",
    command: npmCommand,
    args: ["run", "build"],
  },
  {
    label: "Check generated API documentation",
    command: npmCommand,
    args: ["run", "test:api-docs"],
  },
  { label: "Check documentation examples", command: npmCommand, args: ["run", "test:docs"] },
  { label: "Check package API types", command: npmCommand, args: ["run", "typecheck:packages"] },
  {
    label: "Test TypeScript",
    command: npmCommand,
    args: ["test"],
  },
  { label: "Test replay contracts", command: npmCommand, args: ["run", "test:replay:unit"] },
  { label: "Test recorded chart interactions", command: npmCommand, args: ["run", "test:replay"] },
  {
    label: "Lint publishable packages",
    command: npmCommand,
    args: ["run", "lint:packages"],
  },
  {
    rust: true,
    label: "Check Rust formatting",
    command: cargoCommand,
    args: ["fmt", "--check"],
  },
  {
    rust: true,
    label: "Lint Rust",
    command: cargoCommand,
    args: ["clippy", "--all-targets", "--locked", "--", "-D", "warnings"],
  },
  {
    rust: true,
    label: "Test Rust",
    command: cargoCommand,
    args: ["test", "--locked"],
  },
  {
    label: "Pack release candidates",
    command: npmCommand,
    args: ["run", "pack:release"],
  },
  {
    label: "Verify registry consumer",
    command: npmCommand,
    args: ["run", "test:registry-consumer", "--", "--packages", ".release"],
  },
  {
    label: "Verify bundlers",
    command: npmCommand,
    args: ["run", "test:bundlers", "--", "--packages", ".release"],
  },
  {
    label: "Build demo",
    command: npmCommand,
    args: ["run", "build:demo"],
  },
  {
    label: "Build documentation site",
    command: npmCommand,
    args: ["run", "build:site"],
    env: {
      KVICKCHART_SITE_TEST_PORT: browserTestPort,
    },
  },
  {
    label: "Test demo browsers",
    command: npmCommand,
    args: ["run", "test:demo:ci"],
    env: {
      KVICKCHART_TEST_PRODUCTION: "1",
      KVICKCHART_TEST_PORT: browserTestPort,
    },
  },
  {
    label: "Test documentation site",
    command: npmCommand,
    args: ["run", "test:site:ci"],
    env: {
      KVICKCHART_SITE_TEST_PORT: browserTestPort,
    },
  },
  { label: "Build and verify GitHub Pages", command: npmCommand, args: ["run", "test:pages"] },
];

for (const step of steps) {
  if (step.rust && process.env.KVICKCHART_SKIP_RUST === "1") continue;
  process.stdout.write(`\n=== ${step.label} ===\n`);
  const exitCode = await run(step);
  if (exitCode !== 0) {
    process.exitCode = exitCode;
    break;
  }
}

function run({ command, args, env = {} }) {
  return new Promise((resolveExitCode, reject) => {
    const child = spawn(command, args, {
      cwd: workspaceRoot,
      env: {
        ...process.env,
        ...env,
      },
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`${command} terminated with signal ${signal}`));
        return;
      }
      resolveExitCode(code ?? 1);
    });
  });
}

function availablePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a browser-test port."));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolvePort(port);
      });
    });
  });
}
