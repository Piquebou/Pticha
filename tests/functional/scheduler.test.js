// Scheduled messages and reminders: due times, due items, lateness
import { describe, it, expect } from "vitest";
import { messagePresets, reminderPresets, parseLocalDateTime, dueItems, LATE_MS, whenLabel } from "../../src/scheduler.js";

const at = (iso) => new Date(iso);

describe("suggested times", () => {
  it("message: in 1 h, this evening 6 pm (if not passed yet), tomorrow 9 am, Monday 9 am", () => {
    const labels = messagePresets(at("2026-12-02T10:00:00")).map((p) => p.label);   // Wednesday morning
    expect(labels).toEqual(["In 1 hour", "This evening at 6 pm", "Tomorrow at 9 am", "Monday at 9 am"]);
    expect(messagePresets(at("2026-12-02T19:00:00")).map((p) => p.label)).not.toContain("This evening at 6 pm");
    // Sunday: "tomorrow" is already Monday → no duplicate
    expect(messagePresets(at("2026-12-06T10:00:00")).map((p) => p.label)).toEqual(["In 1 hour", "This evening at 6 pm", "Tomorrow at 9 am"]);
    const monday = messagePresets(at("2026-12-02T10:00:00")).find((p) => p.label === "Monday at 9 am");
    expect(new Date(monday.at).toString()).toMatch(/Mon Dec 07 2026 09:00/);
  });
  it("reminder: 20 min, 1 h, 3 h, tomorrow 9 am", () => {
    const now = at("2026-12-02T10:00:00");
    const p = reminderPresets(now);
    expect(p.map((x) => x.at - now)).toEqual([20 * 60e3, 3600e3, 3 * 3600e3, +at("2026-12-03T09:00:00") - now]);
  });
  it("typed date and time: future only", () => {
    const now = at("2026-12-02T10:00:00");
    expect(parseLocalDateTime("2026-12-02T10:30", now)).toBe(+at("2026-12-02T10:30:00"));
    expect(parseLocalDateTime("2026-12-02T09:30", now)).toBeNull();
    expect(parseLocalDateTime("anything", now)).toBeNull();
    expect(whenLabel(+at("2026-12-02T10:30:00"))).toMatch(/Wednesday.*10:30/);
  });
});

describe("due items", () => {
  it("on time → sent; very late message (Pticha closed) → confirmation asked; late reminder → shown", () => {
    const now = +at("2026-12-02T10:00:00");
    const items = [
      { id: "future", kind: "message", at: now + 1000 },
      { id: "on-time", kind: "message", at: now - 30e3 },
      { id: "late", kind: "message", at: now - LATE_MS - 1 },
      { id: "late-reminder", kind: "reminder", at: now - 24 * 3600e3 },
    ];
    const { due, late } = dueItems(items, now);
    expect(due.map((x) => x.id)).toEqual(["on-time", "late-reminder"]);
    expect(late.map((x) => x.id)).toEqual(["late"]);
  });
});
