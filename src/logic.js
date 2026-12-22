// Interface business rules (pure functions, unit-tested)

/** Server reached without HTTPS outside the local machine: credentials and messages would travel in clear. */
export function isInsecureServer(hs) {
  let u;
  try { u = new URL(hs); } catch { return false; }
  return u.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

/**
 * Prepares the typed text before sending:
 * - known `:code:` → emoji
 * - `@all`, `@here` (team messaging habits) and `@room` → whole-room mention (`@room`)
 */
export function prepareOutgoing(text, shortcodes) {
  text = text.replace(/:([a-z0-9_+-]+):/gi, (all, k) => shortcodes.get(k.toLowerCase()) || all);
  let roomMention = false;
  text = text.replace(/(^|\s)@(all|here|room)\b/g, (_, s) => { roomMention = true; return s + "@room"; });
  return { text, roomMention };
}

/** Matrix identifier (@user, #room, !room) targeted by a matrix.to link, otherwise null. */
export function matrixToTarget(href) {
  if (typeof href !== "string") return null;
  let h = href;
  try { h = decodeURI(h); } catch {}
  h = h.replace(/%40/gi, "@").replace(/%3A/gi, ":").replace(/%23/gi, "#").replace(/%21/gi, "!");
  const m = h.match(/^https:\/\/matrix\.to\/#\/([@#!][^?/]+)/);
  return m ? m[1] : null;
}

/** Servers to join through, given by a matrix.to link ("?via=server", at most 5 valid server names). */
export function matrixToVia(href) {
  if (typeof href !== "string") return [];
  const q = href.split("?")[1];
  if (!q) return [];
  const servers = new URLSearchParams(q.split("#")[0]).getAll("via");
  return [...new Set(servers.filter((s) => /^[a-z0-9.-]{1,255}(:\d{1,5})?$/i.test(s) || /^\[[0-9a-f:.]{2,45}\](:\d{1,5})?$/i.test(s)))].slice(0, 5);
}

/** Account filter counter: total unread and whether there is a mention. */
export function aggregateUnread(items) {
  return items.reduce((n, u) => ({ total: n.total + (u.total || 0), hl: n.hl || (u.highlight || 0) > 0 }), { total: 0, hl: false });
}

/** Unread badge label ("@" for a mention, capped at 99+). */
export function badgeLabel(total, mention = false) {
  if (!total) return "";
  return (mention ? "@" : "") + (total > 99 ? "99+" : String(total));
}

/** Account used for a shared room: the preferred account if it is a member, otherwise the first one. */
export function chooseOwner(preferredId, memberIds) {
  if (!memberIds.length) return null;
  return memberIds.includes(preferredId) ? preferredId : memberIds[0];
}

/** Stripe gradient for one or more account colours (equal bands). */
export function stripeGradient(colors) {
  if (!colors.length) return "";
  return `linear-gradient(${colors.map((c, i) => `${c} ${(i * 100) / colors.length}% ${((i + 1) * 100) / colors.length}%`).join(",")})`;
}

/** Full Matrix identifier from user input ("alice", "@alice", "@alice:server"). */
export function normalizeUserId(input, domain) {
  let u = String(input || "").trim();
  if (!u) return "";
  if (!u.startsWith("@")) u = "@" + u;
  if (!u.includes(":")) u += ":" + domain;
  return u;
}

/**
 * Full room address from user input ("general", "#general", "!id:server").
 * Only an alias gets the server added: since room version 12, a room ID has no server ("!abc…").
 */
export function normalizeRoomAddress(input, domain) {
  let r = String(input || "").trim();
  if (!r) return "";
  if (!/^[#!]/.test(r)) r = "#" + r;
  if (r.startsWith("#") && !r.includes(":")) r += ":" + domain;
  return r;
}

/**
 * "Busy" status: no notification (neither window nor sound), except a direct mention or a direct message;
 * badges and counters stay up to date.
 */
export function notificationsMuted(presence, { directMention = false, directMessage = false } = {}) {
  return presence === "busy" && !directMention && !directMessage;
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Does the message mention this user directly (and not only @all / @room)?
 * Matrix explicit mentions (m.mentions) when present; otherwise, older clients: identifier, matrix.to link or display name.
 */
export function isDirectMention(content, userId, displayName) {
  if (!content || !userId) return false;
  const m = content["m.mentions"];
  if (m && typeof m === "object") return Array.isArray(m.user_ids) && m.user_ids.includes(userId);
  const body = String(content.body || ""), html = String(content.formatted_body || "");
  if (body.includes(userId) || html.includes(userId) || html.includes(encodeURIComponent(userId))) return true;
  const name = String(displayName || "").trim();
  return name.length > 1 && new RegExp(`(^|[^\\p{L}\\p{N}_])${escRe(name)}($|[^\\p{L}\\p{N}_])`, "iu").test(body);
}

/** Room versions where the creators have an unlimited power level and are not listed in m.room.power_levels ("Hydra"). */
export const isHydraVersion = (v) => v === "org.matrix.hydra.11" || (/^\d+$/.test(String(v)) && +v >= 12);

/**
 * Who may notify the whole room (@room), computed as the Matrix specification says, independently of the SDK:
 * - room version 12 and later: the creators (sender of m.room.create and its additional_creators) have no limit;
 * - no m.room.power_levels event: the creator has 100, everyone else 0;
 * - otherwise: users[userId], or users_default, or 0; required level: notifications.room, or 50.
 * Returns { level, required, allowed, levelFrom, requiredFrom } ("creator" | "users" | "users_default" | "none" | "default"…).
 */
export function roomNotifyRights({ userId, roomVersion, createSender, additionalCreators = [], powerLevels = null }) {
  const creators = new Set([createSender, ...(Array.isArray(additionalCreators) ? additionalCreators : [])].filter(Boolean));
  let level, levelFrom;
  if (isHydraVersion(roomVersion) && creators.has(userId)) { level = Infinity; levelFrom = "creator"; }
  else if (!powerLevels) { level = userId === createSender ? 100 : 0; levelFrom = "no-power-levels"; }
  else if (Number.isInteger(powerLevels.users?.[userId])) { level = powerLevels.users[userId]; levelFrom = "users"; }
  else if (Number.isInteger(powerLevels.users_default)) { level = powerLevels.users_default; levelFrom = "users_default"; }
  else { level = 0; levelFrom = "default"; }
  const set = Number.isInteger(powerLevels?.notifications?.room);
  const required = set ? powerLevels.notifications.room : 50;
  return { level, required, allowed: level >= required, levelFrom, requiredFrom: set ? "room" : "default" };
}
