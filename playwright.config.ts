import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: "cmd.exe /c \"set INTENT_MVP_DATA_DIR=artifacts\\playwright-data&& pnpm.cmd run build&& pnpm.cmd --filter @intent-mvp/api dev\"",
    url: "http://127.0.0.1:3000/api/health",
    reuseExistingServer: false
  }
});
