// Matrix spaces: which rooms a space holds (sub-spaces included), which spaces are shown at the top level,
// and in which order. Pure functions: the application gives the "m.space.child" state events it knows.

export const SPACE_ORDER_EVENT = "io.github.piquebou.pticha.space_order";
const MAX_DEPTH = 10;

/**
 * Children of a space from its "m.space.child" state events [{ stateKey, content, ts }]:
 * only those with a "via" list (an empty content removes the child), in the specification's order:
 * "order" (printable ASCII, at most 50 characters) first, compared as strings, then the event date, then the identifier.
 */
export function spaceChildren(events) {
  const valid = (o) => typeof o === "string" && o.length <= 50 && /^[\x20-\x7e]*$/.test(o);
  return (events || [])
    .filter((e) => typeof e?.stateKey === "string" && e.stateKey.startsWith("!") && Array.isArray(e.content?.via) && e.content.via.length)
    .map((e) => ({ id: e.stateKey, order: valid(e.content.order) ? e.content.order : null, ts: e.ts || 0, suggested: e.content.suggested === true }))
    .sort((a, b) => (a.order !== null && b.order !== null ? (a.order < b.order ? -1 : a.order > b.order ? 1 : 0) : a.order !== null ? -1 : b.order !== null ? 1 : 0)
      || a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Rooms of a space, sub-spaces included: childrenOf(id) → child identifiers, isSpace(id) → true for a space.
 * Returns the rooms (not the sub-spaces); a cycle (A contains B which contains A) or too deep a tree is cut.
 */
export function roomsInSpace(spaceId, childrenOf, isSpace) {
  const rooms = new Set(), seen = new Set([spaceId]);
  const walk = (id, depth) => {
    if (depth > MAX_DEPTH) return;
    for (const child of childrenOf(id) || []) {
      if (isSpace(child)) {
        if (!seen.has(child)) { seen.add(child); walk(child, depth + 1); }
      } else rooms.add(child);
    }
  };
  walk(spaceId, 0);
  return rooms;
}

/**
 * Spaces shown in the bar: those that are not inside another space the user has joined.
 * Spaces inside each other with no parent above them (A in B, B in A) are shown; what is below them is not.
 */
export function topLevelSpaces(spaceIds, childrenOf) {
  const joined = new Set(spaceIds);
  const kids = (id) => (childrenOf(id) || []).filter((c) => c !== id && joined.has(c));
  const hasParent = new Set(spaceIds.flatMap(kids));
  const covered = new Set();
  const cover = (from) => {                         // every space below "from"
    const queue = kids(from);
    while (queue.length) { const c = queue.shift(); if (!covered.has(c)) { covered.add(c); queue.push(...kids(c)); } }
  };
  const shown = spaceIds.filter((id) => !hasParent.has(id));
  shown.forEach(cover);
  // what is left is only reachable through cycles: the spaces of the cycles are shown
  const inCycle = (id) => { const seen = new Set(), queue = kids(id); while (queue.length) { const c = queue.shift(); if (c === id) return true; if (!seen.has(c)) { seen.add(c); queue.push(...kids(c)); } } return false; };
  const cycles = spaceIds.filter((id) => !covered.has(id) && hasParent.has(id) && inCycle(id));
  cycles.forEach(cover);
  return spaceIds.filter((id) => shown.includes(id) || cycles.includes(id));
}

/** Order of the bar: the order chosen by hand first, then the other spaces by name. */
export function orderSpaces(spaceIds, savedOrder, nameOf) {
  const saved = (Array.isArray(savedOrder) ? savedOrder : []).filter((id) => spaceIds.includes(id));
  const rest = spaceIds.filter((id) => !saved.includes(id)).sort((a, b) => String(nameOf(a)).localeCompare(String(nameOf(b))));
  return [...new Set([...saved, ...rest])];
}

/** New hand-chosen order after moving a space before another one (or to the end when beforeId is null). */
export function moveSpace(order, spaceId, beforeId) {
  const out = order.filter((id) => id !== spaceId);
  const i = beforeId === null ? -1 : out.indexOf(beforeId);
  out.splice(i < 0 ? out.length : i, 0, spaceId);
  return out;
}

/** Order saved in the profile, cleaned (room identifiers only, at most 200). */
export const normalizeSpaceOrder = (data) =>
  [...new Set((Array.isArray(data?.order) ? data.order : []).filter((id) => typeof id === "string" && id.startsWith("!")))].slice(0, 200);
