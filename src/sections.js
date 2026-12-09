// Custom sections of the conversation list ("Projects", "Clients"…), in an order chosen by hand.
// Data saved in the Matrix profile (account data): it follows the user across devices.
// Every function returns new data (no in-place modification).

export const SECTIONS_EVENT = "io.github.piquebou.pticha.sections";
const MAX_SECTIONS = 50, MAX_NAME = 60;

/** Data read from the profile, cleaned (unexpected format → no section). */
export function normalizeSections(data) {
  const list = Array.isArray(data?.sections) ? data.sections : [];
  const seen = new Set();
  const out = [];
  for (const s of list.slice(0, MAX_SECTIONS)) {
    if (!s || typeof s.id !== "string" || !s.id || seen.has(s.id)) continue;
    seen.add(s.id);
    const rooms = [...new Set((Array.isArray(s.rooms) ? s.rooms : []).filter((r) => typeof r === "string" && r.startsWith("!")))];
    out.push({ id: s.id, name: String(s.name || "Section").slice(0, MAX_NAME), rooms });
  }
  // a room belongs to one section only (the first one)
  const owned = new Set();
  for (const s of out) s.rooms = s.rooms.filter((r) => !owned.has(r) && owned.add(r));
  return out;
}

export const sectionOf = (sections, roomId) => sections.find((s) => s.rooms.includes(roomId)) || null;

export function addSection(sections, name, id = "s" + Math.random().toString(36).slice(2, 10)) {
  const n = String(name || "").trim().slice(0, MAX_NAME);
  if (!n || sections.length >= MAX_SECTIONS) return sections;
  return [...sections, { id, name: n, rooms: [] }];
}
export function renameSection(sections, id, name) {
  const n = String(name || "").trim().slice(0, MAX_NAME);
  return n ? sections.map((s) => (s.id === id ? { ...s, name: n } : s)) : sections;
}
/** Removes a section: its rooms return to the usual groups. */
export const removeSection = (sections, id) => sections.filter((s) => s.id !== id);

/** Moves a section up (-1) or down (+1). */
export function moveSection(sections, id, dir) {
  const i = sections.findIndex((s) => s.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= sections.length) return sections;
  const out = [...sections];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * Puts a room in a section (null = remove it from any section), before the room "beforeId"
 * (or at the end). A room appears in one section only.
 */
export function placeRoom(sections, roomId, sectionId, beforeId = null) {
  const out = sections.map((s) => ({ ...s, rooms: s.rooms.filter((r) => r !== roomId) }));
  const target = out.find((s) => s.id === sectionId);
  if (target) {
    const i = beforeId ? target.rooms.indexOf(beforeId) : -1;
    if (i < 0) target.rooms.push(roomId); else target.rooms.splice(i, 0, roomId);
  }
  return out;
}

/** Moves a room up (-1) or down (+1) within its section. */
export function stepRoomInSection(sections, roomId, dir) {
  const sec = sectionOf(sections, roomId);
  if (!sec) return sections;
  const i = sec.rooms.indexOf(roomId), j = i + dir;
  if (j < 0 || j >= sec.rooms.length) return sections;
  return placeRoom(sections, roomId, sec.id, dir < 0 ? sec.rooms[j] : sec.rooms[j + 1] ?? null);
}

/** Rooms of a section in the chosen order (those no longer visible are skipped). */
export const orderedRooms = (section, visibleIds) => section.rooms.filter((r) => visibleIds.has(r));
