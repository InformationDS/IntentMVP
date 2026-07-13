import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { appRoutes } from "./router.js";

const destinations = [
  ["/assistant", "AI 助手"],
  ["/lessons", "课程管理"],
  ["/students", "学员管理"],
  ["/training-records", "训练记录"],
  ["/activity", "操作记录"],
  ["/configuration", "系统配置"]
] as const;

afterEach(cleanup);

describe("application shell", () => {
  it("renders exactly the six approved navigation entries", () => {
    const router = createMemoryRouter(appRoutes, { initialEntries: ["/assistant"] });
    render(<RouterProvider router={router} />);

    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      ["AI 助手", "课程管理", "学员管理", "训练记录", "操作记录", "系统配置"]
    );
  });

  it.each(destinations)("renders %s as %s", async (path, pageName) => {
    const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);

    if (path === "/configuration") {
      expect(await screen.findByText("正在加载配置…")).toBeDefined();
    } else {
      expect((await screen.findByRole("heading")).textContent).toBe(pageName);
    }
  });
});
