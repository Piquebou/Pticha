// Scheduled messages and reminders: suggested times, due items, lateness.
// Storage (encrypted) and sending are done by the application.
import { t as T, locale } from "./i18n.js";

/** Delay after which a scheduled message is no longer sent automatically (pticha was closed). */
export const LATE_MS = 10 * 60e3;

const atHour = (d, h, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
const fmt = (d) => d.toLocaleString(locale(), { weekday: "long", hour: "2-digit", minute: "2-digit" });

/** Suggested times for scheduling a message. */
export function messagePresets(now = new Date()) {
  const out = [{ label: T("In 1 hour"), at: +now + 3600e3 }];
  const tonight = atHour(now, 18);
  if (tonight > now) out.push({ label: T("This evening at 6 pm"), at: +tonight });
  const tomorrow = atHour(now, 9); tomorrow.setDate(tomorrow.getDate() + 1);
  out.push({ label: T("Tomorrow at 9 am"), at: +tomorrow });
  const monday = atHour(now, 9); monday.setDate(monday.getDate() + (((8 - monday.getDay()) % 7) || 7));
  if (+monday !== +tomorrow) out.push({ label: T("Monday at 9 am"), at: +monday });
  return out;
}

/** Suggested times for a reminder. */
export function reminderPresets(now = new Date()) {
  const tomorrow = atHour(now, 9); tomorrow.setDate(tomorrow.getDate() + 1);
  return [
    { label: T("In 20 minutes"), at: +now + 20 * 60e3 },
    { label: T("In 1 hour"), at: +now + 3600e3 },
    { label: T("In 3 hours"), at: +now + 3 * 3600e3 },
    { label: T("Tomorrow at 9 am"), at: +tomorrow },
  ];
}

/** Date picked in a "date and time" field (local value YYYY-MM-DDTHH:MM); null when past or invalid. */
export function parseLocalDateTime(value, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return isNaN(d) || d <= now ? null : +d;
}

/** Due items, split into "to process" and "late" (messages only). */
export function dueItems(items, now = Date.now()) {
  const due = [], late = [];
  for (const it of items) {
    if (it.at > now) continue;
    if (it.kind === "message" && now - it.at > LATE_MS) late.push(it); else due.push(it);
  }
  return { due, late };
}

/** Label of a due time ("Wednesday 09:00"). */
export const whenLabel = (at) => fmt(new Date(at));
