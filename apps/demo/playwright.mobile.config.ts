import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testMatch: ["mobile-audit.spec.ts", "marks-mobile.spec.ts"],
  testIgnore: [],
  timeout: 120_000,
  projects: [
    {
      name: "chromium-touch",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
  ],
});
