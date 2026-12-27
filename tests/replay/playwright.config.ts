import { defineConfig } from "@playwright/test";
import { testPort } from "../../scripts/test-port.ts";

const port = await testPort("REPLAY_PORT");
export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts/,
  workers: Number(process.env.KVICKCHART_TEST_WORKERS ?? 2),
  fullyParallel: true,
  retries: 0,
  timeout: 120000,
  outputDir: process.env.REPLAY_OUTPUT || "./results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "report", open: "never" }],
    ["junit", { outputFile: "results/junit.xml" }],
  ],
  use: {
    channel: "chromium",
    // Headless needs GPU rendering enabled; headed runs use browser defaults.
    launchOptions: { args: process.env.REPLAY_HEADED === "1" ? [] : ["--enable-gpu"] },
    baseURL: `http://127.0.0.1:${port}`,
    headless: process.env.REPLAY_HEADED !== "1",
    trace: process.env.REPLAY_VIDEO === "1" ? "off" : "retain-on-failure",
    actionTimeout: 15000,
    video: process.env.REPLAY_VIDEO === "1"
      ? { mode: "on", size: JSON.parse(process.env.REPLAY_VIDEO_SIZE || '{"width":1291,"height":990}') }
      : "off",
  },
  webServer: {
    command: `node tests/replay/server.mjs ${port}`,
    cwd: "../..",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
  projects: [
    { name: "correctness", grep: /\[correctness\]/ },
    {
      name: "performance",
      grep: /\[performance\]/,
      use: {
        trace: "off",
        channel: "chromium",
      },
    },
  ],
});
