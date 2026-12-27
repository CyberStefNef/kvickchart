import { afterEach, expect, test, vi } from "vite-plus/test";
import { shouldRunDevelopmentDiagnostics } from "../src/internal/runtime-status.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("only development runs the diagnostics", () => {
  expect(shouldRunDevelopmentDiagnostics()).toBe(true);
  vi.stubEnv("NODE_ENV", "production");
  expect(shouldRunDevelopmentDiagnostics()).toBe(false);
  // A browser without a bundler.
  vi.stubGlobal("process", undefined);
  expect(shouldRunDevelopmentDiagnostics()).toBe(false);
});
