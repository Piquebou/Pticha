import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    setupFiles: ["tests/setup.js"],
    include: ["tests/functional/**/*.test.js", "tests/security/**/*.test.js", "tests/regression/**/*.test.js"],
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
      include: ["src/**/*.js", "main-utils.js"],
      // app.js, adminpanel.js: interface assembly, covered by the end-to-end tests (real Matrix server);
      // config.js and emojis.js: data without logic
      exclude: ["src/app.js", "src/adminpanel.js", "src/config.js", "src/emojis.js"],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 80 },
    },
  },
});
