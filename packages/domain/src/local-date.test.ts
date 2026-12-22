import { afterEach, describe, expect, it, vi } from "vitest";
import { todayLocal } from "./local-date";

describe("todayLocal", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("uses the local calendar day", () => {
    expect(todayLocal(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
    expect(todayLocal(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  });

  it("follows the time zone of the device, not UTC", () => {
    const justAfterMidnightInAmsterdam = new Date("2026-01-04T23:30:00Z");
    vi.stubEnv("TZ", "Europe/Amsterdam");
    expect(todayLocal(justAfterMidnightInAmsterdam)).toBe("2026-01-05");
    vi.stubEnv("TZ", "America/New_York");
    expect(todayLocal(justAfterMidnightInAmsterdam)).toBe("2026-01-04");
    vi.stubEnv("TZ", "Pacific/Auckland");
    expect(todayLocal(new Date("2026-12-31T11:30:00Z"))).toBe("2027-01-01");
    vi.stubEnv("TZ", "UTC");
    expect(todayLocal(justAfterMidnightInAmsterdam)).toBe("2026-01-04");
  });

  it("pads month and day, and reads the clock when no moment is given", () => {
    vi.stubEnv("TZ", "Europe/Amsterdam");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-08T10:00:00Z"));
    expect(todayLocal()).toBe("2026-03-08");
  });
});
