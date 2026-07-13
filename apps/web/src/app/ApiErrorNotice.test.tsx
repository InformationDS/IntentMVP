import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client.js";
import { ApiErrorNotice } from "./ApiErrorNotice.js";

describe("ApiErrorNotice", () => {
  it("shows the user-safe error message instead of the provider diagnostic", () => {
    render(
      <ApiErrorNotice
        error={new ApiError({
          code: "UPSTREAM_FAILURE",
          retryable: true,
          userMessage: "暂时无法完成请求，请稍后重试。",
          diagnosticMessage: "provider diagnostic that must not be shown"
        })}
      />
    );

    expect(screen.getByRole("alert").textContent).toBe("暂时无法完成请求，请稍后重试。");
    expect(screen.queryByText("provider diagnostic that must not be shown")).toBeNull();
  });
});
