import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testMatch: "mobile-audit.spec.ts",
  testIgnore: [],
  workers: 1,
  timeout: 120_000,
  projects: [
    {
      name: "android-phone",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
    { name: "small-phone", use: { ...devices["Pixel 7"], viewport: { width: 320, height: 740 } } },
    { name: "tablet", use: { ...devices["iPad Mini"], browserName: "chromium" } },
    { name: "webkit-phone", use: { ...devices["iPhone 13"] } },
  ],
});
