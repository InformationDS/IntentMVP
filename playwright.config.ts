import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: [
    { command: "node_modules\\.bin\\tsx.cmd tests\\e2e\\test-api-server.ts", url: "http://127.0.0.1:3000/api/health", reuseExistingServer: false },
    { command: "apps\\web\\node_modules\\.bin\\vite.cmd --config tests\\e2e\\vite.config.ts", url: "http://127.0.0.1:5173", reuseExistingServer: false }
  ]
});
