import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudentsPage, type StudentsPageApi } from "./StudentsPage.js";

afterEach(cleanup);

describe("StudentsPage", () => {
  it("searches a student and shows their detail with recent training", async () => {
    const user = userEvent.setup();
    const api = {
      listStudents: vi.fn().mockResolvedValue([{ id: "student-1", name: "小王", nextLessonAt: "2026-07-14 19:00" }]),
      getStudent: vi.fn().mockResolvedValue({ id: "student-1", name: "小王", nextLessonAt: "2026-07-14 19:00", recentLessons: ["7 月 10 日课程"], recentTraining: ["深蹲 60kg · 3 组"] })
    } satisfies StudentsPageApi;
    render(<StudentsPage api={api} />);

    await user.type(screen.getByLabelText("搜索学员"), "小王");
    expect(await screen.findByText("小王")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "查看小王详情" }));
    expect(await screen.findByText("深蹲 60kg · 3 组")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "在 AI 助手中操作：小王" })).toHaveAttribute("href", expect.stringContaining("student-1"));
  });

  it("shows empty, loading and error states without student mutation controls", async () => {
    const api = {
      listStudents: vi.fn().mockResolvedValue([]),
      getStudent: vi.fn()
    } satisfies StudentsPageApi;
    const { rerender } = render(<StudentsPage api={api} />);
    expect(await screen.findByText("暂无学员")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /新增|删除|编辑/ })).not.toBeInTheDocument();

    rerender(<StudentsPage api={{ listStudents: vi.fn().mockRejectedValue(new Error("offline")), getStudent: vi.fn() }} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("无法加载学员");
  });
});
