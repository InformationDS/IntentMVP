import { describe, expect, it } from "vitest";
import { FakeClock, FakeIds, createTempDatabasePath } from "../src/index.js";

describe("deterministic test helpers", () => {
  it("returns a fixed clock and ordered ids", () => {
    const clock = new FakeClock("2026-07-13T00:00:00.000Z");
    const ids = new FakeIds();

    expect(clock.now().toISOString()).toBe("2026-07-13T00:00:00.000Z");
    expect(ids.next("lesson")).toBe("lesson_001");
    expect(ids.next("lesson")).toBe("lesson_002");
  });

  it("creates a deterministic temporary sqlite path below TEMP", () => {
    const path = createTempDatabasePath("course overlap");
    expect(path).toContain("intent-mvp-course-overlap-001.sqlite");
  });
});
