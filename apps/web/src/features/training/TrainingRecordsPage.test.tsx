import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrainingRecordsPage, type TrainingRecordListItem, type TrainingRecordsPageApi } from "./TrainingRecordsPage.js";

afterEach(cleanup);

describe("TrainingRecordsPage", () => {
  it("filters records and displays a selected record detail", async () => {
    const user = userEvent.setup();
    const api = {
      listTrainingRecords: vi.fn().mockResolvedValue([{ id: "record-1", studentName: "小王", trainingDate: "2026-07-12", bodyPart: "腿部", summary: "深蹲" }]),
      getTrainingRecord: vi.fn().mockResolvedValue({ id: "record-1", studentName: "小王", trainingDate: "2026-07-12", bodyPart: "腿部", exercises: [{ name: "深蹲", weight: "60kg", sets: 3, reps: 8 }], summary: "状态良好" })
    } satisfies TrainingRecordsPageApi;
    render(<TrainingRecordsPage api={api} />);

    expect(await screen.findByText("腿部")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("训练部位"), "legs");
    expect(api.listTrainingRecords).toHaveBeenLastCalledWith(expect.objectContaining({ bodyPart: "legs" }));
    await user.click(screen.getByRole("button", { name: "查看训练记录 2026-07-12" }));
    expect(await screen.findByText(/60kg/)).toHaveTextContent("60kg · 3 组 · 8 次");
    expect(screen.getByRole("link", { name: "在 AI 助手中操作：训练记录 2026-07-12" })).toHaveAttribute("href", expect.stringContaining("record-1"));
  });

  it("shows loading, empty and failure states", async () => {
    let reject!: (reason: Error) => void;
    const api = { listTrainingRecords: vi.fn(() => new Promise<TrainingRecordListItem[]>((_, fail) => { reject = fail; })), getTrainingRecord: vi.fn() } satisfies TrainingRecordsPageApi;
    render(<TrainingRecordsPage api={api} />);
    expect(screen.getByText("正在加载训练记录…")).toBeInTheDocument();
    reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法加载训练记录");
  });
});
