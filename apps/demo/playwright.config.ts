import { defineConfig, devices } from "@playwright/test";
import { testPort } from "../../scripts/test-port.ts";

const useProductionServer = process.env.KVICKCHART_TEST_PRODUCTION === "1";
const port = useProductionServer ? await testPort("KVICKCHART_TEST_PORT") : 59607;
const baseURL = `http://127.0.0.1:${port}`;
// Headless Firefox has no WebGL2 without a GPU. CI runs it in a window on a
// virtual display, where Mesa's software renderer is available.
const headedCompat = process.env.KVICKCHART_COMPAT_HEADED === "1";
// Chromium draws with the CPU unless it is told to use the graphics card.
const gpu = process.env.KVICKCHART_TEST_GPU === "1"
  ? { args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }
  : {};

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: Number(process.env.KVICKCHART_TEST_WORKERS ?? 2),
  timeout: 60_000,
  reporter: process.env.CI
    ? [["line"], ["html", { open: "never" }]]
    : "list",
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL,
    trace: "retain-on-failure",
    viewport: {
      width: 998,
      height: 997,
    },
  },
  webServer: {
    command: useProductionServer
      ? `pnpm run preview --port ${port}`
      : `pnpm run dev --port ${port}`,
    url: `${baseURL}/`,
    reuseExistingServer: !useProductionServer,
    timeout: 60_000,
  },
  projects: [
    {
      name: "chromium",
      testIgnore: ["demo-performance.spec.ts", "*-mobile.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: gpu,
      },
    },
    {
      name: "phone",
      testMatch: "*-mobile.spec.ts",
      timeout: 120_000,
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
        launchOptions: gpu,
      },
    },
    {
      // Measures times, so nothing else may run next to it.
      name: "performance",
      testMatch: "demo-performance.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: gpu,
      },
    },
    {
      name: "firefox",
      testMatch: "demo-compat.spec.ts",
      // The next Playwright run empties the shared folder, and a failure here would lose its trace.
      outputDir: "./test-results/firefox",
      // Windows on one display cover each other and take the pointer away.
      ...(headedCompat ? { workers: 1 } : {}),
      use: {
        ...devices["Desktop Firefox"],
        headless: !headedCompat,
        launchOptions: {
          // GPU-less CI runners blocklist WebGL; allow Mesa's software renderer.
          firefoxUserPrefs: {
            "webgl.force-enabled": true,
            "webgl.disable-fail-if-major-performance-caveat": true,
          },
        },
      },
    },
    {
      name: "webkit",
      testMatch: "demo-compat.spec.ts",
      use: {
        ...devices["Desktop Safari"],
      },
    },
    {
      name: "webkit-phone",
      testMatch: "taps-mobile.spec.ts",
      outputDir: "./test-results/webkit-phone",
      use: { ...devices["iPhone 13"] },
    },
  ],
});
