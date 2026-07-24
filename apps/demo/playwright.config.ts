import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.KVICKCHART_TEST_PORT ?? 59607);
const baseURL = `http://127.0.0.1:${port}`;
const useProductionServer = process.env.KVICKCHART_TEST_PRODUCTION === "1";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 30_000,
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
      ? `npm run preview -- --port ${port}`
      : `npm run dev -- --port ${port}`,
    url: `${baseURL}/`,
    reuseExistingServer: !useProductionServer,
    timeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
      },
    },
    {
      name: "firefox",
      testMatch: "demo-compat.spec.ts",
      use: {
        ...devices["Desktop Firefox"],
      },
    },
    {
      name: "webkit",
      testMatch: "demo-compat.spec.ts",
      use: {
        ...devices["Desktop Safari"],
      },
    },
  ],
});
