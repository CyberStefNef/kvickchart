import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dist-types/**",
      "**/test-results/**",
      "output/**",
      "apps/demo/tests/**",
      "tests/replay/**",
      "apps/site/tests/**",
    ],
  },
});
