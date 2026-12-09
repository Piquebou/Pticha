// Custom status with a time limit, and quiet hours
import { describe, it, expect } from "vitest";
import { statusExpiry, presenceMessage, quietHoursActive, STATUS_DURATIONS } from "../../src/status.js";

const at = (iso) => new Date(iso);   // local time

describe("custom status", () => {
  it("durations: 30 min, 1 h, 4 h, end of day, end of week (Sunday evening), never", () => {
    const now = at("2026-12-02T10:00:00");    // Wednesday
    expect(statusExpiry("30m", now) - now.getTime()).toBe(30 * 60e3);
    expect(statusExpiry("1h", now) - now.getTime()).toBe(3600e3);
    expect(statusExpiry("4h", now) - now.getTime()).toBe(4 * 3600e3);
    expect(new Date(statusExpiry("today", now)).toString()).toMatch(/Wed Dec 02 2026 23:59:59/);
    expect(new Date(statusExpiry("week", now)).toString()).toMatch(/Sun Dec 06 2026 23:59:59/);
    expect(new Date(statusExpiry("week", at("2026-12-06T09:00:00"))).toString()).toMatch(/Sun Dec 06 2026 23:59:59/);   // Sunday: the same day
    expect(statusExpiry("never", now)).toBeNull();
    expect(STATUS_DURATIONS.map(([k]) => k)).toContain("never");
  });
  it("presence message: \"Busy\" stays recognisable; 100 characters at most", () => {
    expect(presenceMessage("busy", "")).toBe("Busy");
    expect(presenceMessage("busy", "In a meeting")).toBe("Busy — In a meeting");
    expect(presenceMessage("busy", "Busy until 3 pm")).toBe("Busy until 3 pm");
    expect(presenceMessage("online", "Travelling")).toBe("Travelling");
    expect(presenceMessage("online", "x".repeat(300))).toHaveLength(100);
  });
});

describe("quiet hours (scheduled do not disturb)", () => {
  const evenings = { enabled: true, days: [1, 2, 3, 4, 5], start: "18:30", end: "08:30", weekend: false };
  it("disabled or misconfigured: never active", () => {
    expect(quietHoursActive({ ...evenings, enabled: false }, at("2026-12-02T22:00:00"))).toBe(false);
    expect(quietHoursActive({ ...evenings, start: "25:00" }, at("2026-12-02T22:00:00"))).toBe(false);
    expect(quietHoursActive({ ...evenings, start: "09:00", end: "09:00" }, at("2026-12-02T09:00:00"))).toBe(false);
    expect(quietHoursActive(null)).toBe(false);
  });
  it("range crossing midnight: belongs to the day it starts", () => {
    expect(quietHoursActive(evenings, at("2026-12-02T18:29:00"))).toBe(false);   // Wednesday, just before
    expect(quietHoursActive(evenings, at("2026-12-02T18:30:00"))).toBe(true);
    expect(quietHoursActive(evenings, at("2026-12-03T08:29:00"))).toBe(true);    // Thursday morning: continuation of Wednesday
    expect(quietHoursActive(evenings, at("2026-12-03T08:30:00"))).toBe(false);
    expect(quietHoursActive(evenings, at("2026-12-05T07:00:00"))).toBe(true);    // Saturday morning: continuation of Friday
    expect(quietHoursActive(evenings, at("2026-12-05T20:00:00"))).toBe(false);   // Saturday evening: day not ticked
    expect(quietHoursActive(evenings, at("2026-12-07T07:00:00"))).toBe(false);   // Monday morning: Sunday not ticked
  });
  it("range within the day and whole weekend", () => {
    const noon = { enabled: true, days: [3], start: "12:00", end: "13:30", weekend: false };
    expect(quietHoursActive(noon, at("2026-12-02T12:45:00"))).toBe(true);
    expect(quietHoursActive(noon, at("2026-12-03T12:45:00"))).toBe(false);
    expect(quietHoursActive({ ...evenings, weekend: true }, at("2026-12-05T15:00:00"))).toBe(true);
    expect(quietHoursActive({ ...evenings, weekend: true }, at("2026-12-06T23:00:00"))).toBe(true);
  });
});
