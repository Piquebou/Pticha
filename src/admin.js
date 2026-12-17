// Synapse admin API (see the "Admin API" chapter of the Synapse documentation).
// Used by the administration panel only, with a token allowed to call it (server admin; with Matrix
// Authentication Service, a token granted the "urn:synapse:admin:*" scope).

const enc = encodeURIComponent;

export class AdminError extends Error {
  constructor(status, body) {
    super(body?.error || `HTTP ${status}`);
    this.status = status;
    this.errcode = body?.errcode;
  }
}

export class AdminApi {
  /**
   * @param baseUrl homeserver address, e.g. https://example.com
   * @param token access token
   * @param fetchFn fetch implementation (tests)
   * @param refresh optional: returns a new token when the current one has expired (OAuth 2.0 refresh)
   */
  constructor(baseUrl, token, fetchFn = globalThis.fetch.bind(globalThis), refresh = null) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.token = token;
    this.fetch = fetchFn;
    this.refresh = refresh;
  }

  async request(method, path, body, query) {
    try { return await this.send(method, path, body, query); }
    catch (e) {
      if (e.status !== 401 || !this.refresh) throw e;
      this.token = await this.refresh();               // expired token: renewed once, then the request again
      return this.send(method, path, body, query);
    }
  }

  async send(method, path, body, query) {
    const qs = query ? "?" + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])) : "";
    const res = await this.fetch(this.baseUrl + path + qs, {
      method, cache: "no-store",
      headers: { Authorization: "Bearer " + this.token, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
    if (!res.ok) throw new AdminError(res.status, json);
    return json;
  }

  // ----- server -----
  /** Is this user a server administrator? (only an admin token may ask) */
  async isAdmin(userId) { return !!(await this.request("GET", `/_synapse/admin/v1/users/${enc(userId)}/admin`)).admin; }
  serverVersion() { return this.request("GET", "/_synapse/admin/v1/server_version"); }
  backgroundUpdates() { return this.request("GET", "/_synapse/admin/v1/background_updates/status"); }
  scheduledTasks() { return this.request("GET", "/_synapse/admin/v1/scheduled_tasks"); }

  // ----- users -----
  /** Users, page by page: { users, next_token, total } */
  listUsers({ from = 0, limit = 50, name, deactivated = true, guests = false, orderBy = "name", dir = "f" } = {}) {
    return this.request("GET", "/_synapse/admin/v2/users", undefined, { from, limit, name, deactivated, guests, order_by: orderBy, dir });
  }
  getUser(userId) { return this.request("GET", `/_synapse/admin/v2/users/${enc(userId)}`); }
  /** Creates or modifies an account (password, display name, admin, deactivated…). */
  putUser(userId, body) { return this.request("PUT", `/_synapse/admin/v2/users/${enc(userId)}`, body); }
  devices(userId) { return this.request("GET", `/_synapse/admin/v2/users/${enc(userId)}/devices`); }
  renameDevice(userId, deviceId, displayName) { return this.request("PUT", `/_synapse/admin/v2/users/${enc(userId)}/devices/${enc(deviceId)}`, { display_name: displayName }); }
  deleteDevice(userId, deviceId) { return this.request("DELETE", `/_synapse/admin/v2/users/${enc(userId)}/devices/${enc(deviceId)}`); }
  joinedRooms(userId) { return this.request("GET", `/_synapse/admin/v1/users/${enc(userId)}/joined_rooms`); }
  /** Deactivation; erase = also erase the messages for new members (GDPR). */
  deactivate(userId, erase = false) { return this.request("POST", `/_synapse/admin/v1/deactivate/${enc(userId)}`, { erase }); }
  /** Reactivation: a password is required unless the server delegates authentication. */
  reactivate(userId, password) { return this.putUser(userId, { deactivated: false, ...(password ? { password } : {}) }); }
  setAdmin(userId, admin) { return this.request("PUT", `/_synapse/admin/v1/users/${enc(userId)}/admin`, { admin }); }
  suspend(userId, suspend) { return this.request("PUT", `/_synapse/admin/v1/suspend/${enc(userId)}`, { suspend }); }
  shadowBan(userId, banned) { return this.request(banned ? "POST" : "DELETE", `/_synapse/admin/v1/users/${enc(userId)}/shadow_ban`, banned ? {} : undefined); }
  resetPassword(userId, newPassword, logoutDevices = true) {
    return this.request("POST", `/_synapse/admin/v1/reset_password/${enc(userId)}`, { new_password: newPassword, logout_devices: logoutDevices });
  }

  // ----- rooms -----
  /** Rooms, page by page: { rooms, next_batch, total_rooms } */
  listRooms({ from = 0, limit = 50, search, orderBy = "joined_members", dir = "b" } = {}) {
    return this.request("GET", "/_synapse/admin/v1/rooms", undefined, { from, limit, search_term: search, order_by: orderBy, dir });
  }
  getRoom(roomId) { return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}`); }
  roomMembers(roomId) { return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}/members`); }
  blockStatus(roomId) { return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}/block`); }
  setBlocked(roomId, block) { return this.request("PUT", `/_synapse/admin/v1/rooms/${enc(roomId)}/block`, { block }); }
  /** Deletes a room (in the background): members removed, optionally blocked and purged. Returns { delete_id }. */
  deleteRoom(roomId, { block = false, purge = true, message } = {}) {
    return this.request("DELETE", `/_synapse/admin/v2/rooms/${enc(roomId)}`, { block, purge, ...(message ? { message } : {}) });
  }
  deleteStatus(deleteId) { return this.request("GET", `/_synapse/admin/v2/rooms/delete_status/${enc(deleteId)}`); }
  /** Purges the history before a date (local messages kept unless deleteLocal). Returns { purge_id }. */
  purgeHistory(roomId, beforeTs, deleteLocal = false) {
    return this.request("POST", `/_synapse/admin/v1/purge_history/${enc(roomId)}`, { purge_up_to_ts: beforeTs, delete_local_events: deleteLocal });
  }
  purgeStatus(purgeId) { return this.request("GET", `/_synapse/admin/v1/purge_history_status/${enc(purgeId)}`); }
  /** Makes a local user join a room (the user must be allowed to, or the room public). */
  joinUser(roomIdOrAlias, userId) { return this.request("POST", `/_synapse/admin/v1/join/${enc(roomIdOrAlias)}`, { user_id: userId }); }
  /** Gives a local user the highest power level in a room. */
  makeRoomAdmin(roomId, userId) { return this.request("POST", `/_synapse/admin/v1/rooms/${enc(roomId)}/make_room_admin`, { user_id: userId }); }

  // ----- per-user settings -----
  /** Rate limit override: { messages_per_second, burst_count } (empty: the server's defaults). */
  getRatelimit(userId) { return this.request("GET", `/_synapse/admin/v1/users/${enc(userId)}/override_ratelimit`); }
  /** 0 / 0 = no limit at all (bots, bridges). */
  setRatelimit(userId, messagesPerSecond, burstCount) {
    return this.request("POST", `/_synapse/admin/v1/users/${enc(userId)}/override_ratelimit`, { messages_per_second: messagesPerSecond, burst_count: burstCount });
  }
  clearRatelimit(userId) { return this.request("DELETE", `/_synapse/admin/v1/users/${enc(userId)}/override_ratelimit`); }
  /** Experimental features enabled per user: { features: { msc3026: true, … } } */
  getExperimentalFeatures(userId) { return this.request("GET", `/_synapse/admin/v1/experimental_features/${enc(userId)}`); }
  setExperimentalFeatures(userId, features) { return this.request("PUT", `/_synapse/admin/v1/experimental_features/${enc(userId)}`, { features }); }
  /** Raw account data: { account_data: { global: {…}, rooms: { roomId: {…} } } } */
  accountData(userId) { return this.request("GET", `/_synapse/admin/v1/users/${enc(userId)}/accountdata`); }

  // ----- room history and state -----
  /** Events of a room page by page: { chunk, start, end } (dir "b": older, "f": newer). */
  roomMessages(roomId, { from, dir = "b", limit = 50 } = {}) {
    return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}/messages`, undefined, { from, dir, limit });
  }
  /** An event with the ones around it: { event, events_before, events_after, start, end } */
  roomContext(roomId, eventId, limit = 20) { return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}/context/${enc(eventId)}`, undefined, { limit }); }
  /** Closest event to a date: { event_id, origin_server_ts } */
  timestampToEvent(roomId, ts, dir = "f") { return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}/timestamp_to_event`, undefined, { ts, dir }); }
  /** Current state events of a room: { state: [...] } (space children: m.space.child). */
  roomState(roomId) { return this.request("GET", `/_synapse/admin/v1/rooms/${enc(roomId)}/state`); }

  // ----- reports (abuse reports sent by users) -----
  /** Reports, most recent first: { event_reports, next_token, total } */
  listReports({ from = 0, limit = 50, userId, roomId } = {}) {
    return this.request("GET", "/_synapse/admin/v1/event_reports", undefined, { from, limit, dir: "b", user_id: userId, room_id: roomId });
  }
  getReport(id) { return this.request("GET", `/_synapse/admin/v1/event_reports/${enc(id)}`); }
  deleteReport(id) { return this.request("DELETE", `/_synapse/admin/v1/event_reports/${enc(id)}`); }
  /** Redacts (deletes for everyone) the events of a user, optionally in given rooms only. */
  redactUserEvents(userId, rooms = [], reason) {
    return this.request("POST", `/_synapse/admin/v1/user/${enc(userId)}/redact`, { rooms, ...(reason ? { reason } : {}) });
  }

  // ----- media -----
  /** Media uploaded by a user: { media, next_token, total } */
  userMedia(userId, { from = 0, limit = 50 } = {}) {
    return this.request("GET", `/_synapse/admin/v1/users/${enc(userId)}/media`, undefined, { from, limit, order_by: "created_ts", dir: "b" });
  }
  /** Media of a room: { local: [mxc], remote: [mxc] } */
  roomMedia(roomId) { return this.request("GET", `/_synapse/admin/v1/room/${enc(roomId)}/media`); }
  quarantineMedia(serverName, mediaId, on = true) { return this.request("POST", `/_synapse/admin/v1/media/${on ? "" : "un"}quarantine/${enc(serverName)}/${enc(mediaId)}`, {}); }
  quarantineRoomMedia(roomId) { return this.request("POST", `/_synapse/admin/v1/room/${enc(roomId)}/media/quarantine`, {}); }
  quarantineUserMedia(userId) { return this.request("POST", `/_synapse/admin/v1/user/${enc(userId)}/media/quarantine`, {}); }
  /** Protected media are never quarantined. */
  protectMedia(mediaId, on = true) { return this.request("POST", `/_synapse/admin/v1/media/${on ? "" : "un"}protect/${enc(mediaId)}`, {}); }
  deleteMedia(serverName, mediaId) { return this.request("DELETE", `/_synapse/admin/v1/media/${enc(serverName)}/${enc(mediaId)}`); }
  /** Deletes the media of a user (the most recent page given by from / limit). */
  deleteUserMedia(userId, { from = 0, limit = 500 } = {}) {
    return this.request("DELETE", `/_synapse/admin/v1/users/${enc(userId)}/media`, undefined, { from, limit, order_by: "created_ts", dir: "b" });
  }
  /** Removes copies of other servers' media not used since a date. Returns { deleted }. */
  purgeRemoteMediaCache(beforeTs) { return this.request("POST", "/_synapse/admin/v1/purge_media_cache", {}, { before_ts: beforeTs }); }

  /** Thumbnail of a media (moderation preview): a Blob, or null (quarantined, deleted, not an image). */
  async mediaThumbnail(serverName, mediaId, size = 160) {
    const res = await this.fetch(`${this.baseUrl}/_matrix/client/v1/media/thumbnail/${enc(serverName)}/${enc(mediaId)}?width=${size}&height=${size}&method=scale`,
      { cache: "no-store", headers: { Authorization: "Bearer " + this.token } });
    return res.ok ? res.blob() : null;
  }

  // ----- statistics -----
  /** Media usage per user, largest first: { users, next_token, total } */
  usersMediaStats({ from = 0, limit = 50, search } = {}) {
    return this.request("GET", "/_synapse/admin/v1/statistics/users/media", undefined, { from, limit, order_by: "media_length", dir: "b", search_term: search });
  }
  /** Estimated database size per room: { rooms: [{ room_id, estimated_size }] } */
  roomsDatabaseStats() { return this.request("GET", "/_synapse/admin/v1/statistics/database/rooms"); }

  // ----- federation -----
  /** Remote servers this server talks to: { destinations, next_token, total } */
  listDestinations({ from = 0, limit = 50, search } = {}) {
    return this.request("GET", "/_synapse/admin/v1/federation/destinations", undefined, { from, limit, destination: search, order_by: "destination" });
  }
  destinationRooms(destination) { return this.request("GET", `/_synapse/admin/v1/federation/destinations/${enc(destination)}/rooms`); }
  /** Retries an unreachable server at once (instead of waiting for the back-off). */
  resetDestination(destination) { return this.request("POST", `/_synapse/admin/v1/federation/destinations/${enc(destination)}/reset_connection`, {}); }

  // ----- registration tokens -----
  listRegistrationTokens() { return this.request("GET", "/_synapse/admin/v1/registration_tokens"); }
  /** New token: { token?, uses_allowed?, expiry_time? } (a random token when none is given). */
  createRegistrationToken(body = {}) { return this.request("POST", "/_synapse/admin/v1/registration_tokens/new", body); }
  updateRegistrationToken(token, body) { return this.request("PUT", `/_synapse/admin/v1/registration_tokens/${enc(token)}`, body); }
  deleteRegistrationToken(token) { return this.request("DELETE", `/_synapse/admin/v1/registration_tokens/${enc(token)}`); }
}

/** "mxc://server/id" → [server, id], or null. */
export function parseMxc(mxc) {
  const m = /^mxc:\/\/([^/]+)\/([A-Za-z0-9_-]+)$/.exec(String(mxc || ""));
  return m ? [m[1], m[2]] : null;
}

/** Human size (bytes → KB, MB, GB), decimal point of the interface language given by the caller. */
export function humanSize(bytes, units = ["B", "KB", "MB", "GB", "TB"]) {
  let n = Number(bytes) || 0, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${i ? n.toFixed(1) : n} ${units[i]}`;
}

/** Random password: 20 characters, letters, digits and symbols, from the cryptographic generator. */
export function generatePassword(length = 20) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.!?";
  const out = [];
  const buf = new Uint32Array(length);
  globalThis.crypto.getRandomValues(buf);
  for (const n of buf) out.push(chars[n % chars.length]);
  return out.join("");
}

/** Badges shown next to an account: admin, deactivated, suspended, shadow-banned, guest, bot / appservice. */
export function userBadges(u) {
  const b = [];
  if (u.admin) b.push("admin");
  if (u.deactivated) b.push("deactivated");
  if (u.suspended) b.push("suspended");
  if (u.shadow_banned) b.push("shadow-banned");
  if (u.is_guest) b.push("guest");
  if (u.user_type === "bot" || u.user_type === "support" || u.appservice_id) b.push("bot");
  return b;
}

/**
 * CSV (comma or semicolon, first line = column names, quotes "…" with "" inside, CRLF or LF, UTF-8 BOM).
 * Returns objects keyed by lower-case column names; empty lines are skipped.
 */
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((v) => v.trim() !== ""));
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

/** Truthy CSV value: true, yes, 1, oui, sí… */
export const csvBool = (v) => /^(true|yes|y|1|oui|o|si|sí|x)$/i.test(String(v || "").trim());

