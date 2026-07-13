import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { appRoutes } from "./router.js";

const destinations = [
  ["/assistant", "AI 助手"],
  ["/lessons", "课程管理"],
  ["/students", "学员管理"],
  ["/training-records", "训练记录"],
  ["/activity", "活动记录"],
  ["/configuration", "系统配置"]
] as const;

afterEach(cleanup);

describe("application shell", () => {
  it("renders exactly the six approved navigation entries", () => {
    const router = createMemoryRouter(appRoutes, { initialEntries: ["/assistant"] });
    render(<RouterProvider router={router} />);

    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      destinations.map(([, label]) => label)
    );
  });

  it.each(destinations)("renders %s as %s", (path, pageName) => {
    const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);

    expect(screen.getByRole("heading").textContent).toBe(pageName);
  });
});
