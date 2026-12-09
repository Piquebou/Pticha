import { defineConfig } from "vitest/config";

// End-to-end tests: real Electron application + real Matrix server (see tests/e2e/global-setup.js)
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/e2e/**/*.e2e.js"],
    globalSetup: ["tests/e2e/global-setup.js"],
    testTimeout: 120000,
    hookTimeout: 180000,
    fileParallelism: false,
    retry: 0,
  },
});
