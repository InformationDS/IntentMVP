import { cleanup, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LessonsPage, type LessonListItem, type LessonsPageApi } from "./LessonsPage.js";

afterEach(cleanup);

describe("LessonsPage", () => {
  it("shows a cancelled lesson from the resource api", async () => {
    const api = {
      listLessons: vi.fn().mockResolvedValue([{
        id: "lesson-1", studentName: "小王", startAt: "2026-07-14T09:00:00.000Z",
        endAt: "2026-07-14T10:00:00.000Z", displayTime: "19:00–20:00", status: "cancelled",
        updatedAt: "2026-07-13T01:00:00.000Z"
      }]),
      getLesson: vi.fn()
    } satisfies LessonsPageApi;

    render(<LessonsPage api={api} />);
    expect(await screen.findByText("已取消")).toBeInTheDocument();
    expect(screen.getByText("19:00–20:00")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "在 AI 助手中操作：小王" })).toHaveAttribute(
      "href", "/assistant?context=%7B%22type%22%3A%22lesson%22%2C%22id%22%3A%22lesson-1%22%7D"
    );
  });

  it("loads day, week and list views with schedule filters", async () => {
    const user = userEvent.setup();
    const api = { listLessons: vi.fn().mockResolvedValue([]), getLesson: vi.fn() } satisfies LessonsPageApi;
    render(<LessonsPage api={api} />);

    await screen.findByText("暂无课程");
    await user.selectOptions(screen.getByLabelText("视图"), "week");
    await user.selectOptions(screen.getByLabelText("状态"), "cancelled");
    expect(api.listLessons).toHaveBeenLastCalledWith(expect.objectContaining({ view: "week", status: "cancelled" }));
    expect(screen.getByText("暂无课程")).toBeInTheDocument();
  });

  it("loads a read-only lesson detail from the resource api", async () => {
    const user = userEvent.setup();
    const api = {
      listLessons: vi.fn().mockResolvedValue([{
        id: "lesson-1", studentName: "小王", startAt: "2026-07-14T09:00:00.000Z",
        endAt: "2026-07-14T10:00:00.000Z", displayTime: "19:00–20:00", status: "scheduled",
        updatedAt: "2026-07-13T01:00:00.000Z"
      }]),
      getLesson: vi.fn().mockResolvedValue({
        id: "lesson-1", studentName: "小王", startAt: "2026-07-14T09:00:00.000Z",
        endAt: "2026-07-14T10:00:00.000Z", displayTime: "19:00–20:00", status: "scheduled",
        updatedAt: "2026-07-13T01:00:00.000Z", notes: "下肢训练"
      })
    };

    render(<LessonsPage api={api} />);
    await user.click(await screen.findByRole("button", { name: "查看小王课程详情" }));
    expect(api.getLesson).toHaveBeenCalledWith("lesson-1");
    expect(await screen.findByText("下肢训练")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "小王课程详情" })).getByRole("link", { name: "在 AI 助手中操作：小王" })).toHaveAttribute("href", expect.stringContaining("lesson-1"));
  });

  it("shows loading and a safe api failure", async () => {
    let reject!: (reason: Error) => void;
    const api = { listLessons: vi.fn(() => new Promise<LessonListItem[]>((_, fail) => { reject = fail; })), getLesson: vi.fn() } satisfies LessonsPageApi;
    render(<LessonsPage api={api} />);
    expect(screen.getByText("正在加载课程…")).toBeInTheDocument();
    reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法加载课程");
  });
});
