// Saved messages ("read later"): bookmarks on messages, kept in the Matrix profile (account data) of the account
// that sees the room, so they follow the user across devices. Every function returns a new list.

export const SAVED_EVENT = "io.github.piquebou.pticha.saved";
export const MAX_SAVED = 500;

const isRoomId = (v) => typeof v === "string" && /^![^\s]{1,255}$/.test(v);
const isEventId = (v) => typeof v === "string" && /^\$[^\s]{1,255}$/.test(v);

/** List read from the profile, cleaned: valid identifiers, one entry per message, most recent first, bounded. */
export function normalizeSaved(data) {
  const seen = new Set(), out = [];
  for (const it of Array.isArray(data?.items) ? data.items : []) {
    if (!it || !isRoomId(it.roomId) || !isEventId(it.eventId) || seen.has(it.eventId)) continue;
    seen.add(it.eventId);
    out.push({ roomId: it.roomId, eventId: it.eventId, ts: Number.isFinite(it.ts) ? it.ts : 0 });
  }
  return out.sort((a, b) => b.ts - a.ts).slice(0, MAX_SAVED);
}

export const isSaved = (list, eventId) => list.some((it) => it.eventId === eventId);

/** Saves a message (first in the list) or removes it when it is already saved. */
export function toggleSaved(list, roomId, eventId, now = Date.now()) {
  if (isSaved(list, eventId)) return removeSaved(list, eventId);
  if (!isRoomId(roomId) || !isEventId(eventId)) return list;
  return [{ roomId, eventId, ts: now }, ...list].slice(0, MAX_SAVED);
}

export const removeSaved = (list, eventId) => list.filter((it) => it.eventId !== eventId);
