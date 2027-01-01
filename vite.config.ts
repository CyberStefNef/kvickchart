import { existsSync } from "node:fs";
import { defineConfig } from "vite-plus";

/**
 * Every check and build of the repository. `vp run <task>` first runs what the task needs, and
 * skips everything whose files did not change since it last passed.
 */

const rust = ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", "src/**", "{packages/native-css,packages/python-native,extensions/mcp/render}/Cargo.toml"];
// What other crates get from the engine: everything but its tests.
const engine = [...rust, "!src/**/*tests.rs", "!src/**/*_bench.rs"];
const nativeCss = [...engine, "packages/native-css/**"];
const packages = [
  "pnpm-lock.yaml",
  "tsconfig*.json",
  "packages/{core,react,wasm-renderer}/**",
  // What earlier versions of a build left there says nothing about this one.
  "!packages/react/docs/**", "!packages/react/AGENTS.md",
];
const site = [
  "apps/site/**", "docs/**", "registry/**", "registry.json", "scripts/{build-registry,build-package-docs,generate-api-docs}.mjs",
  "!apps/site/{dist,.generated,test-results,playwright-report}/**",
];
const demo = ["apps/demo/**", "!apps/demo/{dist,dist-types,test-results,playwright-report}/**"];
const viewer = ["packages/python/viewer/**", "packages/python/package.json", "scripts/wasm-bindgen.mjs"];
// Vite+ records which files the command reads. The lockfile stands for node_modules.
const tracked = [{ auto: true as const }, "pnpm-lock.yaml"];
// The tarballs are the same after a commit that does not change them, release.json is not.
const packed = [...tracked, "!.release/release.json"];
const never = ["!**/node_modules/**", "!**/target/**", "!**/*.tsbuildinfo", "!**/{__pycache__,.mypy_cache,.venv}/**"];

// Chromium draws with the CPU unless it is told to use the graphics card.
const gpu = existsSync("/dev/dri/renderD128") ? "KVICKCHART_TEST_GPU=1 " : "";
const demoTests = `${gpu}KVICKCHART_TEST_PRODUCTION=1 playwright test --config apps/demo/playwright.config.ts`;
const siteTests = `${gpu}playwright test --config apps/site/playwright.config.ts`;
const demoInput = ["pnpm-lock.yaml", "scripts/*.ts", "apps/demo/{dist,tests}/**", "apps/demo/playwright.config.ts"];
const siteInput = ["pnpm-lock.yaml", "scripts/*.ts", "apps/site/{dist,tests}/**", "apps/site/playwright.config.ts"];

/** `output` is what a cached run puts back. Anything the command reads belongs in `input`, unless it is `tracked`. */
function task(command: string | string[], input: (string | { auto: true })[], options: { needs?: string[]; output?: string[]; env?: string[] } = {}) {
  return {
    command,
    dependsOn: options.needs ?? [],
    cache: {
      input: [...input, ...never],
      output: options.output ?? [],
      env: options.env ?? [],
      untrackedEnv: ["CARGO_*", "RUST*", "KVICKCHART_*", "PLAYWRIGHT_*", "PYTHON*", "GITHUB_*", "RUNNER_*"],
    },
  };
}

/** A list of tasks under one name. */
const all = (...needs: string[]) => ({ command: "node --version", dependsOn: needs, cache: false as const });

export default defineConfig({
  run: {
    // One failure should not hide the others.
    bail: false,
    tasks: {
      // Builds. `wasm` is quick by default; CI builds the file that is published.
      wasm: task("bash scripts/package-wasm.sh", [
        ...engine, "!src/native/**", "!src/bin/**", "scripts/{package-wasm.sh,shorten-wasm-names.mjs,wasm-bindgen.mjs,wasm-split.mjs,wasm-first.txt}", "packages/wasm-renderer/scripts/kvickchart-vite.js",
      ], { output: ["packages/wasm-renderer/src/generated/**"], env: ["CI", "KVICKCHART_WASM", "KVICKCHART_WASM_NAMES", "KVICKCHART_WASM_PROFILE"] }),
      packages: task([
        "pnpm run generate:site",
        "node scripts/build-package-docs.mjs",
        "tsc -b",
        "node packages/wasm-renderer/scripts/copy-generated.mjs",
      ], [...packages, "!packages/*/dist/**", ...site, ...demo], {
        needs: ["wasm"],
        output: [
          "packages/{core,react,wasm-renderer}/dist/**", "packages/{core,react,wasm-renderer}/*.tsbuildinfo", "packages/react/docs/**",
          "packages/react/AGENTS.md", "apps/site/.generated/**", "apps/demo/dist-types/**", "apps/*/*.tsbuildinfo",
        ],
      }),
      site: task("pnpm --filter @kvickchart/site exec vp build", [...packages, "!packages/*/dist/**", ...site, "!apps/site/tests/**", "!apps/site/playwright.config.ts"], {
        needs: ["packages"], output: ["apps/site/dist/**"],
      }),
      demo: task("pnpm --filter @kvickchart/demo exec vp build", [...packages, "!packages/*/dist/**", ...demo, "!apps/demo/tests/**", "!apps/demo/playwright.config.ts"], {
        needs: ["packages"], output: ["apps/demo/dist/**"],
      }),
      mcp: task("node extensions/mcp/build.mjs", [...nativeCss, ...packages, ...viewer, "packages/python-native/OFL*.txt", "extensions/mcp/**", "!extensions/mcp/{dist,tests}/**"], {
        needs: ["packages"], output: ["extensions/mcp/dist/**"], env: ["CI", "KVICKCHART_MCP_PROFILE"],
      }),
      // The page of notebooks, the Python viewer and the editors.
      viewer: task(["tsc -p packages/python/viewer/tsconfig.json", "node packages/python/viewer/build.mjs"], tracked, {
        needs: ["packages"], output: ["packages/python/src/kvickchart/viewer.js", "packages/python/THIRD_PARTY_NOTICES.txt"],
      }),
      vscode: task("node extensions/vscode/build.mjs", tracked, {
        needs: ["viewer"], output: ["extensions/vscode/{assets/**,compatibility.json}"],
      }),

      // Checks without a browser.
      "test:rust": task([
        "cargo fmt --check",
        "cargo clippy --workspace --all-targets --features kvickchart/native --locked -- -D warnings",
        // The native feature only adds tests, so one run has them all.
        "cargo test --locked -p kvickchart -p kvickchart-native-css --features kvickchart/native --lib",
      ], [...rust, "examples/*.rs", "packages/{native-css,python-native}/**", "extensions/mcp/render/**"]),
      "test:unit": task("vp test run", tracked, { needs: ["packages"] }),
      "test:types": task([
        "pnpm run typecheck",
        "tsc -p registry/tsconfig.json",
        "tsc -p extensions/mcp/tsconfig.json",
        "shadcn registry validate registry.json",
      ], tracked, { needs: ["packages"] }),
      "test:docs": task([
        "node scripts/check-docs.mjs",
        "node scripts/generate-api-docs.mjs --check",
      ], tracked, { needs: ["packages"] }),
      "test:python": task("node scripts/test-python.mjs", tracked, { needs: ["vscode"], env: ["KVICKCHART_PYTHON"] }),

      // Checks in a browser.
      "test:site": task(`${siteTests} --project=chromium --project=phone`, siteInput, { needs: ["site"] }),
      "test:demo": task(`${demoTests} --project=chromium --project=phone`, demoInput, { needs: ["demo"] }),
      "test:replay": task([
        "node --test tests/replay/case.test.mjs",
        "node scripts/replay.mjs test",
      ], [...tracked, "!tests/replay/{dist,results,report}/**"], { needs: ["packages"] }),
      "test:mcp": task("node extensions/mcp/tests/check.mjs", tracked, { needs: ["mcp"] }),

      // Checks of what gets published.
      // Names the commit it was made from, so it is never taken from the cache.
      pack: { command: "node scripts/release.mjs pack", dependsOn: ["packages"], cache: false },
      "test:packages": task(
        'for package in .release/*.tgz; do publint "$package" --strict && attw "$package" --profile esm-only || exit 1; done',
        ["pnpm-lock.yaml", ".release/*.tgz"], { needs: ["pack"] },
      ),
      "test:consumer": task("node scripts/verify-registry-consumer.mjs --packages .release", packed, { needs: ["pack"] }),
      "test:bundlers": task("node scripts/verify-bundlers.mjs --packages .release", packed, { needs: ["pack"] }),
      "test:pages": task("node scripts/verify-pages.mjs", [...siteInput, "scripts/verify-pages.mjs"], {
        needs: ["site"], output: [".release/site/**"],
      }),

      // `pnpm check` and `pnpm check:release`.
      browsers: all("test:site", "test:demo", "test:replay"),
      everyday: all("test:rust", "test:unit", "test:types", "test:docs", "browsers", "test:mcp", "test:python"),
      release: all("everyday", "test:packages", "test:consumer", "test:bundlers", "test:pages"),

      // GitHub has no graphics card: Chromium runs the main tests there, Firefox the basic ones in a window.
      "test:site:ci": task(`${siteTests} --project=chromium`, siteInput, { needs: ["site"] }),
      "test:demo:ci": task(`${demoTests} --project=chromium --project=phone smoke compat marks.spec marks-hover areas axis-navigation keys touch-mobile taps-mobile`, demoInput, { needs: ["demo"] }),
      "test:firefox": task(
        `KVICKCHART_TEST_PRODUCTION=1 ${process.env.KVICKCHART_COMPAT_HEADED ? "xvfb-run -a " : ""}playwright test --config apps/demo/playwright.config.ts --project=firefox`,
        demoInput, { needs: ["demo"] },
      ),
      ci: all("test:unit", "test:types", "test:docs", "test:packages", "test:consumer", "test:bundlers", "site", "demo"),
      "ci:browsers": all("test:replay", "test:demo:ci", "test:firefox", "test:site:ci", "test:pages"),
    },
  },
  test: {
    include: ["packages/{core,react,wasm-renderer}/tests/**/*.test.{ts,tsx}", "{scripts,tests/startup}/*.test.ts"],
  },
});
