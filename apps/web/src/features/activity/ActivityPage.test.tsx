import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityPage, type ActivityPageApi } from "./ActivityPage.js";

afterEach(cleanup);

describe("ActivityPage", () => {
  it("filters activity by outcome and expands the stored audit diff", async () => {
    const api = {
      listActivity: vi.fn()
        .mockResolvedValueOnce([
          { id: "event-1", description: "已取消小王的课程", intent: "cancel_lesson", outcome: "completed", createdAt: "2026-07-13T10:00:00.000Z" }
        ])
        .mockResolvedValueOnce([]),
      getAuditDetail: vi.fn().mockResolvedValue({
        id: "event-1",
        before: { status: "scheduled" },
        after: { status: "cancelled" }
      })
    } satisfies ActivityPageApi;

    render(<ActivityPage api={api} />);

    expect(await screen.findByText("已取消小王的课程")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "查看变更" }));
    expect(await screen.findByText(/scheduled/)).not.toBeNull();
    expect(screen.getByText(/cancelled/)).not.toBeNull();

    fireEvent.change(screen.getByLabelText("结果筛选"), { target: { value: "rejected" } });
    expect(await screen.findByText("没有符合条件的操作记录。")).not.toBeNull();
    expect(api.listActivity).toHaveBeenLastCalledWith({ outcome: "rejected" });
  });

  it("renders loading and request failure states", async () => {
    let reject!: (reason: Error) => void;
    const api = {
      listActivity: vi.fn().mockImplementation(() => new Promise((_, failure) => { reject = failure; })),
      getAuditDetail: vi.fn()
    } satisfies ActivityPageApi;

    render(<ActivityPage api={api} />);
    expect(screen.getByText("正在加载操作记录…")).not.toBeNull();
    reject(new Error("offline"));
    expect((await screen.findByRole("alert")).textContent).toBe("无法加载操作记录，请稍后重试。");
  });
});
