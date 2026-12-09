// Custom status with an expiry and scheduled "do not disturb" (quiet hours)
import { t as T, locale } from "./i18n.js";

/** Durations offered for a custom status. */
export const STATUS_DURATIONS = [
  ["never", T("Don't clear")],
  ["30m", T("30 minutes")],
  ["1h", T("1 hour")],
  ["4h", T("4 hours")],
  ["today", T("Today")],
  ["week", T("This week")],
];

/** Expiry time (ms) of a status, or null when it does not clear. */
export function statusExpiry(choice, now = new Date()) {
  const t = now.getTime();
  switch (choice) {
    case "30m": return t + 30 * 60e3;
    case "1h": return t + 60 * 60e3;
    case "4h": return t + 4 * 60 * 60e3;
    case "today": { const d = new Date(now); d.setHours(23, 59, 59, 999); return d.getTime(); }
    case "week": { const d = new Date(now); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); d.setHours(23, 59, 59, 999); return d.getTime(); }   // Sunday evening
    default: return null;
  }
}

/** Message sent to the server: "Busy" stays recognisable by other clients even with custom text. */
export function presenceMessage(presence, custom) {
  const c = String(custom || "").trim().slice(0, 100);
  if (presence !== "busy") return c;
  return c && !/oc{1,2}up|busy|dnd/i.test(c) ? T("Busy — {0}", c) : c || T("Busy");
}

const minutes = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
};

/**
 * Are quiet hours active at this date?
 * schedule = { enabled, days: [0..6] (0 = Sunday), start: "18:00", end: "08:30", weekend: bool }
 * A range that crosses midnight belongs to the day it starts (Friday 18:00 → Saturday 08:30 = Friday).
 */
export function quietHoursActive(schedule, date = new Date()) {
  if (!schedule?.enabled) return false;
  const day = date.getDay(), now = date.getHours() * 60 + date.getMinutes();
  if (schedule.weekend && (day === 0 || day === 6)) return true;
  const start = minutes(schedule.start), end = minutes(schedule.end);
  if (start === null || end === null || start === end) return false;
  const days = new Set(schedule.days || []);
  if (start < end) return days.has(day) && now >= start && now < end;
  const prev = (day + 6) % 7;
  return (days.has(day) && now >= start) || (days.has(prev) && now < end);
}
