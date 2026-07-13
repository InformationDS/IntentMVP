import { test, expect } from "@playwright/test";

test.describe.serial("mock LLM MVP browser acceptance", () => {
  test("1. configures default duration and exercise library", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/configuration");
    await page.getByLabel("默认课程时长（分钟）").fill("60");
    await page.getByRole("button", { name: "保存课程设置" }).click();
    await page.getByRole("button", { name: "添加动作" }).click();
    await page.getByLabel("动作名称").fill("深蹲");
    await page.getByLabel("别名（逗号分隔）").fill("杠铃深蹲");
    await page.getByLabel("训练部位").fill("leg");
    await page.getByRole("button", { name: "保存动作" }).click();
    await expect(page.getByText("深蹲（启用）")).toBeVisible();
  });

  test("2. schedules a lesson and verifies it in Lessons", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/assistant");
    await page.getByLabel("输入消息").fill("给小王排课");
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByText("课程已创建。")).toBeVisible();
    await page.goto("http://127.0.0.1:5173/lessons");
    await expect(page.getByText("小王").first()).toBeVisible();
  });

  test("3. restores a clarification after refresh", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/assistant");
    await page.getByLabel("输入消息").fill("明天给小王排课");
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByText("这节课几点开始？")).toBeVisible();
    await page.reload();
    await expect(page.getByText("这节课几点开始？")).toBeVisible();
  });

  test("4. declines then confirms a cancellation", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/assistant");
    await page.getByLabel("输入消息").fill("取消小王的课");
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByRole("button", { name: "取消" })).toBeVisible();
    await page.getByRole("button", { name: "取消" }).click();
    await page.getByLabel("输入消息").fill("取消小王的课");
    await page.getByRole("button", { name: "发送" }).click();
    await page.getByRole("button", { name: "确认" }).click();
    await expect(page.getByText("课程已取消。")).toBeVisible();
  });

  test("5. records training and verifies Training Records", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/assistant");
    await page.getByLabel("输入消息").fill("记录训练");
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByText("训练记录已创建。")).toBeVisible();
    await page.goto("http://127.0.0.1:5173/training-records");
    await expect(page.getByText("小王").first()).toBeVisible();
  });

  test("6. confirms a training-record update", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/assistant");
    await page.getByLabel("输入消息").fill("修改训练记录");
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByRole("button", { name: "确认" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "确认" })).toBeVisible();
    await page.getByRole("button", { name: "确认" }).click();
    await expect(page.getByText("训练记录已更新。")).toBeVisible();
  });

  test("7. shows a critical rejection in Activity", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/assistant");
    await page.getByLabel("输入消息").fill("删除小王训练记录");
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByText("该操作已被安全策略拒绝。")).toBeVisible();
    await page.goto("http://127.0.0.1:5173/activity");
    await expect(page.getByRole("list", { name: "操作记录列表" }).getByText(/delete_record · 已拒绝/)).toBeVisible();
  });

  test("8. masks the LLM key", async ({ page }) => {
    await page.goto("http://127.0.0.1:5173/configuration");
    await page.getByLabel("Base URL").fill("https://provider.example/v1");
    await page.getByLabel("模型").fill("mock-model");
    await page.getByLabel("API Key").fill("test-secret-key-1234");
    await page.getByRole("button", { name: "保存 LLM 设置" }).click();
    await expect(page.getByText(/Key 后四位：1234/)).toBeVisible();
    await expect(page.locator("body")).not.toContainText("test-secret-key-1234");
  });

  test("9. keeps resource pages read-only", async ({ page }) => {
    for (const path of ["/lessons", "/students", "/training-records"]) {
      await page.goto(`http://127.0.0.1:5173${path}`);
      await expect(page.getByText("此页面只读")).toBeVisible();
      await expect(page.getByRole("button", { name: /添加|保存|删除/ })).toHaveCount(0);
    }
  });
});
