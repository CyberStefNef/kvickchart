import { defineConfig, devices } from "@playwright/test";
import { testPort } from "../../scripts/test-port.ts";

const port = await testPort("KVICKCHART_SITE_TEST_PORT");
const baseURL = `http://127.0.0.1:${port}`;

// Chromium draws with the CPU unless it is told to use the graphics card.
const gpu = process.env.KVICKCHART_TEST_GPU === "1"
  ? { args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] }
  : {};

export default defineConfig({
  testDir: "./tests",
  workers: Number(process.env.KVICKCHART_TEST_WORKERS ?? 2),
  fullyParallel: true,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      testIgnore: "mobile.spec.ts",
      use: { ...devices["Desktop Chrome"], launchOptions: gpu },
    },
    {
      name: "phone",
      testMatch: "mobile.spec.ts",
      use: { ...devices["Pixel 7"], viewport: { width: 320, height: 740 }, launchOptions: gpu },
    },
    { name: "webkit-phone", testMatch: "mobile.spec.ts", use: { ...devices["iPhone 13"] } },
  ],
  webServer: {
    command: `pnpm run preview --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
