import { test, expect } from "@playwright/test";

test("UI server is available to Chromium", async ({ page }) => {
  const response = await page.goto("http://127.0.0.1:5173", { waitUntil: "domcontentloaded" });
  expect(response?.ok(), "the configured browser test server must expose the Vite web application").toBe(true);
  await expect(page).toHaveTitle(/Intent MVP/i);
});
