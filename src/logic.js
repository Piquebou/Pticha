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
// Text emoticons converted into emojis when a message is sent (":)" → 🙂), as in other team messaging apps
export const EMOTICONS = {
  ":-)": "\u{1F642}", ":)": "\u{1F642}", "=)": "\u{1F642}", ":-(": "\u{1F641}", ":(": "\u{1F641}", ";-)": "\u{1F609}", ";)": "\u{1F609}",
  ":-D": "\u{1F600}", ":D": "\u{1F600}", "=D": "\u{1F600}", "xD": "\u{1F606}", "XD": "\u{1F606}",
  ":-P": "\u{1F61B}", ":P": "\u{1F61B}", ":-p": "\u{1F61B}", ":p": "\u{1F61B}", ";-P": "\u{1F61C}", ";P": "\u{1F61C}", ";p": "\u{1F61C}",
  ":-O": "\u{1F62E}", ":O": "\u{1F62E}", ":-o": "\u{1F62E}", ":o": "\u{1F62E}", ":'(": "\u{1F622}", ":-|": "\u{1F610}", ":|": "\u{1F610}",
  ":-/": "\u{1F615}", ":/": "\u{1F615}", ":-*": "\u{1F618}", ":*": "\u{1F618}", "<3": "\u2764\ufe0f", "</3": "\u{1F494}",
  "8-)": "\u{1F60E}", "B-)": "\u{1F60E}", "^^": "\u{1F60A}", "^_^": "\u{1F60A}", ">:(": "\u{1F620}", "-_-": "\u{1F611}",
};
const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EMOTICON_RE = new RegExp(`(^|\\s)(${Object.keys(EMOTICONS).sort((a, b) => b.length - a.length).map(escRx).join("|")})(?=$|\\s|[.,!?;:](?:\\s|$))`, "g");
/**
 * Replaces the emoticons written alone (between spaces, at the start or the end, or before a final punctuation mark);
 * nothing inside code (`…` and ``` blocks), addresses or times ("12:30", "http://").
 */
export function replaceEmoticons(text) {
  return String(text).split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(EMOTICON_RE, (_, before, e) => before + EMOTICONS[e]))).join("");
}

export function prepareOutgoing(text, shortcodes, { emoticons = false } = {}) {
  if (emoticons) text = replaceEmoticons(text);
  text = text.replace(/:([a-z0-9_+-]+):/gi, (all, k) => shortcodes.get(k.toLowerCase()) || all);
  let roomMention = false;
  // "@room" alone (also before a punctuation mark, "@room: …"), never a user ID ("@room:example.org") or "@all-hands"
  text = text.replace(/(^|\s)@(all|here|room)(?![\w-]|:[^\s])/g, (_, s) => { roomMention = true; return s + "@room"; });
  return { text, roomMention };
}

// ----- Messages too long for Matrix -----
/** Largest event a Matrix server accepts: 65,536 bytes for the whole event (content, IDs, signatures, hashes). */
export const MAX_EVENT_BYTES = 65536;
const EVENT_ENVELOPE = 2048;                    // room and event IDs, sender, timestamps, hashes, signatures…
const utf8Length = (s) => new TextEncoder().encode(s).length;
/**
 * Estimated size of the event that will carry this content. In an encrypted room the content is encrypted
 * (Megolm, base64: a third larger) together with the event type and the room ID, plus the session fields.
 */
export function estimatedEventBytes(content, encrypted = false) {
  const n = utf8Length(JSON.stringify(content));
  return encrypted ? Math.ceil(((n + 160) * 4) / 3) + 640 + EVENT_ENVELOPE : n + EVENT_ENVELOPE;
}
/** Would the server refuse this message for its size? */
export const isTooLargeForMessage = (content, encrypted = false) => estimatedEventBytes(content, encrypted) > MAX_EVENT_BYTES;
/** Check while typing, on the text alone: too long for a message whatever its formatting? */
export const isTextTooLarge = (text, encrypted = false) => isTooLargeForMessage({ msgtype: "m.text", body: text }, encrypted);
/** Name of the text file that carries a message too long: "message-2026-12-23-1405.txt" (local time). */
export function longMessageFileName(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `message-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.txt`;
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
  // old room versions accept levels written as text ("50")
  const lv = (v) => (Number.isInteger(v) ? v : typeof v === "string" && /^\s*-?\d{1,15}\s*$/.test(v) ? parseInt(v, 10) : null);
  let level, levelFrom;
  if (isHydraVersion(roomVersion) && creators.has(userId)) { level = Infinity; levelFrom = "creator"; }
  else if (!powerLevels) { level = userId === createSender ? 100 : 0; levelFrom = "no-power-levels"; }
  else if (lv(powerLevels.users?.[userId]) !== null) { level = lv(powerLevels.users[userId]); levelFrom = "users"; }
  else if (lv(powerLevels.users_default) !== null) { level = lv(powerLevels.users_default); levelFrom = "users_default"; }
  else { level = 0; levelFrom = "default"; }
  const set = lv(powerLevels?.notifications?.room) !== null;
  const required = set ? lv(powerLevels.notifications.room) : 50;
  return { level, required, allowed: level >= required, levelFrom, requiredFrom: set ? "room" : "default" };
}
