import { describe, expect, it } from "vitest";
import { formatElapsed } from "./elapsed";

describe("formatElapsed", () => {
  const opened = "2026-12-25T10:00:00.000Z";
  const start = new Date(opened).getTime();

  it("shows minutes under one hour", () => {
    expect(formatElapsed(opened, start + 12 * 60000)).toBe("12 min");
  });

  it("shows hours and minutes after one hour", () => {
    expect(formatElapsed(opened, start + 75 * 60000)).toBe("1 hr 15 min");
  });

  it("shows whole hours without leftover minutes", () => {
    expect(formatElapsed(opened, start + 120 * 60000)).toBe("2 hr");
  });
});
