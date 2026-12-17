// Matrix Authentication Service admin API (/api/admin/v1, JSON:API format, cursor pagination).
// Needs a token with the "urn:mas:admin" scope (only granted to MAS administrators).
// With MAS, accounts are managed here (creation, password, deactivation, sessions, e-mails, identity
// provider links, registration tokens), not through the Synapse admin API.
import { AdminError } from "./admin.js";

const enc = encodeURIComponent;

/** JSON:API resource → plain object { id, ...attributes }. */
const flat = (r) => (r ? { id: r.id, ...(r.attributes || {}) } : null);

export class MasAdminApi {
  /**
   * @param issuer MAS address (OAuth 2.0 issuer, e.g. https://auth.example.com/)
   * @param token access token with the urn:mas:admin scope
   * @param fetchFn fetch implementation (tests)
   * @param refresh optional: new token when the current one has expired
   */
  constructor(issuer, token, fetchFn = globalThis.fetch.bind(globalThis), refresh = null) {
    this.base = new URL("api/admin/v1/", String(issuer).endsWith("/") ? issuer : issuer + "/").href;
    this.token = token;
    this.fetch = fetchFn;
    this.refresh = refresh;
  }

  async request(method, path, body, query) {
    try { return await this.send(method, path, body, query); }
    catch (e) {
      if (e.status !== 401 || !this.refresh) throw e;
      this.token = await this.refresh();
      return this.send(method, path, body, query);
    }
  }

  async send(method, path, body, query) {
    const qs = query ? "?" + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])) : "";
    const res = await this.fetch(this.base + path + qs, {
      method, cache: "no-store",
      headers: { Authorization: "Bearer " + this.token, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
    if (!res.ok) throw new AdminError(res.status, { error: json.errors?.map((e) => e.title).join(", ") || json.error });
    return json;
  }

  /** List page: { items, next (cursor), total } */
  async list(path, { after, first = 50, filters = {} } = {}) {
    const query = { "page[first]": first, "page[after]": after, count: "true" };
    for (const [k, v] of Object.entries(filters)) query[`filter[${k}]`] = v;
    const r = await this.request("GET", path, undefined, query);
    const data = r.data || [];
    const next = data.length === first ? data.at(-1)?.meta?.page?.cursor || data.at(-1)?.id : null;
    return { items: data.map(flat), next, total: r.meta?.count };
  }
  async one(method, path, body) { return flat((await this.request(method, path, body)).data); }

  // ----- server -----
  version() { return this.request("GET", "version"); }
  siteConfig() { return this.request("GET", "site-config"); }

  // ----- users -----
  listUsers({ after, search, status } = {}) { return this.list("users", { after, filters: { search, status } }); }
  /** MAS account of a Matrix localpart, or null. */
  async userByUsername(username) {
    try { return await this.one("GET", `users/by-username/${enc(username)}`); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  createUser(username, displayname) { return this.one("POST", "users", { username, ...(displayname ? { displayname } : {}) }); }
  setPassword(id, password) { return this.one("POST", `users/${enc(id)}/set-password`, { password }); }
  /** "Can request admin": the user may obtain the admin scopes (server administration). */
  setAdmin(id, admin) { return this.one("POST", `users/${enc(id)}/set-admin`, { admin }); }
  lock(id) { return this.one("POST", `users/${enc(id)}/lock`); }
  unlock(id) { return this.one("POST", `users/${enc(id)}/unlock`); }
  /** Deactivation; erase = also erase the account's data on the homeserver. */
  deactivate(id, erase = false) { return this.one("POST", `users/${enc(id)}/deactivate`, { skip_erase: !erase }); }
  reactivate(id) { return this.one("POST", `users/${enc(id)}/reactivate`); }

  // ----- sessions -----
  /** Sessions of a user, by kind: compat (password / SSO login), oauth2 (applications), personal (access tokens), user (browser). */
  sessions(kind, userId, { status = "active", after } = {}) {
    const path = { compat: "compat-sessions", oauth2: "oauth2-sessions", personal: "personal-sessions", user: "user-sessions" }[kind];
    return this.list(path, { after, filters: { [kind === "personal" ? "owner_user" : "user"]: userId, status } });
  }
  /** Ends a session (the device is signed out). */
  finishSession(kind, id) {
    const path = { compat: "compat-sessions", oauth2: "oauth2-sessions", user: "user-sessions" }[kind];
    return kind === "personal" ? this.one("POST", `personal-sessions/${enc(id)}/revoke`) : this.one("POST", `${path}/${enc(id)}/finish`);
  }
  oauth2Client(id) { return this.one("GET", `oauth2-clients/${enc(id)}`); }

  // ----- e-mail addresses -----
  emails(userId) { return this.list("user-emails", { filters: { user: userId }, first: 100 }); }
  addEmail(userId, email) { return this.one("POST", "user-emails", { user_id: userId, email }); }
  deleteEmail(id) { return this.request("DELETE", `user-emails/${enc(id)}`); }

  // ----- identity provider links -----
  links(userId) { return this.list("upstream-oauth-links", { filters: { user: userId }, first: 100 }); }
  deleteLink(id) { return this.request("DELETE", `upstream-oauth-links/${enc(id)}`); }
  providers() { return this.list("upstream-oauth-providers", { first: 100 }); }

  // ----- registration tokens -----
  registrationTokens({ after, valid } = {}) { return this.list("user-registration-tokens", { after, filters: { valid } }); }
  /** { token?, usage_limit?, expires_at? (ISO 8601) } */
  createRegistrationToken(body = {}) { return this.one("POST", "user-registration-tokens", body); }
  revokeRegistrationToken(id, revoke = true) { return this.one("POST", `user-registration-tokens/${enc(id)}/${revoke ? "revoke" : "unrevoke"}`); }
}
