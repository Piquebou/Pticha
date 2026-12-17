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
