import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AssistantPage,
  type AssistantConversation,
  type AssistantConversationResult,
  type AssistantPageApi
} from "./AssistantPage.js";

afterEach(cleanup);

const emptyConversation: AssistantConversation = { messages: [] };

function renderAssistant(overrides: Partial<AssistantPageApi> = {}, onNavigate = vi.fn()) {
  const api: AssistantPageApi = {
    loadConversation: vi.fn().mockResolvedValue(emptyConversation),
    sendMessage: vi.fn().mockResolvedValue({ outcome: { kind: "completed", message: "已完成" } }),
    confirmPendingAction: vi.fn().mockResolvedValue({ outcome: { kind: "completed", message: "已完成" } }),
    ...overrides
  };

  render(<AssistantPage api={api} onNavigate={onNavigate} />);
  return { api, onNavigate };
}

describe("AssistantPage", () => {
  it("renders a confirmation preview and posts the structured decision", async () => {
    const confirmPendingAction = vi.fn().mockResolvedValue({ outcome: { kind: "completed", message: "课程已取消" } });
    const { api } = renderAssistant({
      loadConversation: vi.fn().mockResolvedValue({
        messages: [],
        pendingAction: {
          id: "action-1",
          kind: "confirmation",
          title: "取消课程前请确认",
          summary: "小王 · 2026-07-14 19:00",
          confirmLabel: "确认取消",
          cancelLabel: "暂不取消"
        }
      }),
      confirmPendingAction
    });
    const user = userEvent.setup();

    expect((await screen.findByText("取消课程前请确认")).textContent).toBe("取消课程前请确认");
    expect(screen.getByText("小王 · 2026-07-14 19:00").textContent).toBe("小王 · 2026-07-14 19:00");
    await user.click(screen.getByRole("button", { name: "确认取消" }));

    expect(api.confirmPendingAction).toHaveBeenCalledWith("action-1", true);
    expect((await screen.findByText("课程已取消")).textContent).toBe("课程已取消");
  });

  it("submits a clarification answer after showing the deterministic question", async () => {
    const { api } = renderAssistant({
      loadConversation: vi.fn().mockResolvedValue({
        messages: [],
        outcome: { kind: "clarification", message: "请补充日期" }
      })
    });
    const user = userEvent.setup();

    expect((await screen.findByText("请补充日期")).textContent).toBe("请补充日期");
    await user.type(screen.getByLabelText("输入消息"), "明天下午三点");
    await user.click(screen.getByRole("button", { name: "发送" }));

    expect(api.sendMessage).toHaveBeenCalledWith("明天下午三点");
  });

  it("renders ambiguous target choices as structured action buttons", async () => {
    const { api } = renderAssistant({
      loadConversation: vi.fn().mockResolvedValue({
        messages: [],
        pendingAction: {
          id: "target-1",
          kind: "ambiguous_target",
          title: "请选择要修改的课程",
          choices: [
            { id: "lesson-1", label: "小王 · 周一 19:00", value: "lesson-1" },
            { id: "lesson-2", label: "小王 · 周三 19:00", value: "lesson-2" }
          ]
        }
      })
    });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "小王 · 周三 19:00" }));

    expect(api.sendMessage).toHaveBeenCalledWith("lesson-2");
  });

  it.each([
    ["rejected", "该操作已拒绝"],
    ["failed", "操作失败，请重试"],
    ["expired", "该操作已过期"]
  ] as const)("renders the %s terminal outcome", async (kind, message) => {
    renderAssistant({
      loadConversation: vi.fn().mockResolvedValue({ messages: [], outcome: { kind, message } })
    });

    expect((await screen.findByText(message)).textContent).toBe(message);
  });

  it("restores existing conversation messages", async () => {
    renderAssistant({
      loadConversation: vi.fn().mockResolvedValue({
        messages: [
          { id: "message-1", role: "user", content: "帮我排课" },
          { id: "message-2", role: "assistant", content: "请提供日期" }
        ]
      })
    });

    expect((await screen.findByText("帮我排课")).textContent).toBe("帮我排课");
    expect(screen.getByText("请提供日期").textContent).toBe("请提供日期");
  });

  it("navigates to a returned resource link after a successful write", async () => {
    const onNavigate = vi.fn();
    const { api } = renderAssistant({
      sendMessage: vi.fn().mockResolvedValue({
        outcome: {
          kind: "completed",
          message: "课程已创建",
          resource: { href: "/lessons/lesson-1", label: "查看课程" }
        }
      })
    }, onNavigate);
    const user = userEvent.setup();

    await screen.findByRole("button", { name: "发送" });
    await user.type(screen.getByLabelText("输入消息"), "明天下午给小王排课");
    await user.click(screen.getByRole("button", { name: "发送" }));

    expect(api.sendMessage).toHaveBeenCalledWith("明天下午给小王排课");
    expect(onNavigate).toHaveBeenCalledWith("/lessons/lesson-1");
  });

  it("creates an action button from a structured outcome rather than its text", async () => {
    const { api } = renderAssistant({
      loadConversation: vi.fn().mockResolvedValue({
        messages: [],
        outcome: {
          kind: "clarification",
          message: "请选择课程",
          actions: [{ id: "choose-1", label: "周三 19:00", kind: "send_message", value: "lesson-2" }]
        }
      })
    });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "周三 19:00" }));

    expect(api.sendMessage).toHaveBeenCalledWith("lesson-2");
  });

  it("prevents duplicate submission while a message is in flight", async () => {
    let resolveMessage: ((value: AssistantConversationResult) => void) | undefined;
    const pendingMessage = new Promise<AssistantConversationResult>((resolve) => {
      resolveMessage = resolve;
    });
    const { api } = renderAssistant({ sendMessage: vi.fn().mockReturnValue(pendingMessage) });
    const user = userEvent.setup();

    await screen.findByRole("button", { name: "发送" });
    await user.type(screen.getByLabelText("输入消息"), "帮我排课");
    await user.dblClick(screen.getByRole("button", { name: "发送" }));

    expect(api.sendMessage).toHaveBeenCalledTimes(1);
    resolveMessage?.({ outcome: { kind: "completed", message: "已完成" } });
  });

  it("keeps the input after a retryable failure", async () => {
    const user = userEvent.setup();
    renderAssistant({
      sendMessage: vi.fn().mockRejectedValue({ retryable: true, userMessage: "网络暂不可用" })
    });

    await screen.findByRole("button", { name: "发送" });
    const input = screen.getByLabelText("输入消息");
    await user.type(input, "帮我排课");
    await user.click(screen.getByRole("button", { name: "发送" }));

    expect((await screen.findByRole("alert")).textContent).toBe("网络暂不可用");
    expect((input as HTMLInputElement).value).toBe("帮我排课");
  });
});
