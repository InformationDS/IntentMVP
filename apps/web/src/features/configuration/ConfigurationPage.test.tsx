import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigurationPage, type ConfigurationPageApi } from "./ConfigurationPage.js";

afterEach(cleanup);

const initial = {
  defaultLessonDurationMinutes: 60,
  llm: { configured: true, baseUrl: "https://llm.example/v1", model: "model-a", keyLast4: "1234" },
  exercises: [{ id: "exercise-1", name: "深蹲", aliases: ["squat"], bodyParts: ["leg"], active: true, version: 1 }]
};

function createApi(overrides: Partial<ConfigurationPageApi> = {}): ConfigurationPageApi {
  return {
    getConfiguration: vi.fn().mockResolvedValue(initial),
    updateConfiguration: vi.fn().mockResolvedValue(initial),
    addExercise: vi.fn().mockResolvedValue(initial.exercises[0]),
    updateExercise: vi.fn().mockResolvedValue(initial.exercises[0]),
    deactivateExercise: vi.fn().mockResolvedValue(undefined),
    clearLlmKey: vi.fn().mockResolvedValue(undefined),
    testLlmConnection: vi.fn().mockResolvedValue({ ok: true, latencyMs: 42 }),
    ...overrides
  };
}

describe("ConfigurationPage", () => {
  it("never renders the full api key", async () => {
    const api = createApi();
    render(<ConfigurationPage api={api} />);

    expect(await screen.findByText(/1234/)).not.toBeNull();
    expect(screen.queryByText("secret-api-key-1234")).toBeNull();
    expect(screen.queryByDisplayValue("secret-api-key-1234")).toBeNull();
  });

  it("validates default lesson duration in fifteen-minute increments", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<ConfigurationPage api={api} />);

    await screen.findByDisplayValue("60");
    await user.clear(screen.getByLabelText("默认课程时长（分钟）"));
    await user.type(screen.getByLabelText("默认课程时长（分钟）"), "50");
    await user.click(screen.getByRole("button", { name: "保存课程设置" }));

    expect(screen.getByRole("alert").textContent).toBe("课程时长必须是 15 至 240 分钟之间的 15 分钟倍数。");
    expect(api.updateConfiguration).not.toHaveBeenCalled();
  });

  it("adds, edits, and deactivates an exercise", async () => {
    const user = userEvent.setup();
    const api = createApi({
      addExercise: vi.fn().mockResolvedValue({ id: "exercise-2", name: "硬拉", aliases: [], bodyParts: ["back"], active: true, version: 1 })
    });
    render(<ConfigurationPage api={api} />);

    await screen.findByRole("button", { name: "编辑深蹲" });
    await user.click(screen.getByRole("button", { name: "添加动作" }));
    await user.type(screen.getByLabelText("动作名称"), "硬拉");
    await user.type(screen.getByLabelText("训练部位"), "back");
    await user.click(screen.getByRole("button", { name: "保存动作" }));
    expect(api.addExercise).toHaveBeenCalledWith({ name: "硬拉", aliases: [], bodyParts: ["back"] });

    await user.click(screen.getByRole("button", { name: "编辑深蹲" }));
    const nameInput = screen.getByLabelText("动作名称");
    await user.clear(nameInput);
    await user.type(nameInput, "杠铃深蹲");
    await user.click(screen.getByRole("button", { name: "保存动作" }));
    expect(api.updateExercise).toHaveBeenCalledWith(expect.objectContaining({ id: "exercise-1", name: "杠铃深蹲" }));

    await user.click(screen.getByRole("button", { name: "停用深蹲" }));
    expect(api.deactivateExercise).toHaveBeenCalledWith("exercise-1", 1);
  });

  it("filters the action library by exercise name and aliases", async () => {
    const user = userEvent.setup();
    const api = createApi({
      getConfiguration: vi.fn().mockResolvedValue({
        ...initial,
        exercises: [
          ...initial.exercises,
          { id: "exercise-2", name: "硬拉", aliases: ["deadlift"], bodyParts: ["back"], active: true, version: 1 }
        ]
      })
    });
    render(<ConfigurationPage api={api} />);

    await screen.findByRole("button", { name: "编辑深蹲" });
    await user.type(screen.getByLabelText("搜索动作"), "deadlift");

    expect(screen.getByRole("button", { name: "编辑硬拉" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "编辑深蹲" })).toBeNull();
  });

  it("preserves a blank key, clears only after explicit action, and reports connection result", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<ConfigurationPage api={api} />);

    await screen.findByText(/1234/);
    await user.click(screen.getByRole("button", { name: "保存 LLM 设置" }));
    expect(api.updateConfiguration).toHaveBeenCalledWith({
      llm: { baseUrl: "https://llm.example/v1", model: "model-a" }
    });

    await user.click(screen.getByRole("button", { name: "清除 API Key" }));
    expect(api.clearLlmKey).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "测试连接" }));
    expect((await screen.findByRole("status")).textContent).toBe("连接成功（42 ms）");
  });

  it("explains an authentication failure without rendering provider details", async () => {
    const user = userEvent.setup();
    const api = createApi({
      testLlmConnection: vi.fn().mockResolvedValue({ ok: false, latencyMs: 14, errorCode: "LLM_AUTH_FAILED" })
    });
    render(<ConfigurationPage api={api} />);

    await screen.findByText(/1234/);
    await user.click(screen.getByRole("button", { name: "测试连接" }));

    expect((await screen.findByRole("status")).textContent).toBe("连接失败：API Key 无效或没有调用权限。请检查后重新保存。");
  });

  it("explains when a provider completion is not JSON", async () => {
    const user = userEvent.setup();
    const api = createApi({
      testLlmConnection: vi.fn().mockResolvedValue({ ok: false, latencyMs: 14, errorCode: "LLM_RESPONSE_NOT_JSON" })
    });
    render(<ConfigurationPage api={api} />);

    await screen.findByText(/1234/);
    await user.click(screen.getByRole("button", { name: "测试连接" }));

    expect((await screen.findByRole("status")).textContent).toBe("连接失败：服务商返回的内容不是 JSON。请更换支持 JSON 输出的模型后重试。");
  });

  it("renders loading, empty, and request failure states", async () => {
    const loadingApi = createApi({ getConfiguration: vi.fn(() => new Promise<never>(() => undefined)) });
    const { unmount } = render(<ConfigurationPage api={loadingApi} />);
    expect(screen.getByText("正在加载配置…")).not.toBeNull();
    unmount();

    const emptyApi = createApi({ getConfiguration: vi.fn().mockResolvedValue({ ...initial, exercises: [] }) });
    render(<ConfigurationPage api={emptyApi} />);
    expect(await screen.findByText("动作库为空。")).not.toBeNull();
    cleanup();

    const failureApi = createApi({ getConfiguration: vi.fn().mockRejectedValue(new Error("offline")) });
    render(<ConfigurationPage api={failureApi} />);
    expect((await screen.findByRole("alert")).textContent).toBe("无法加载配置，请稍后重试。");
  });
});
