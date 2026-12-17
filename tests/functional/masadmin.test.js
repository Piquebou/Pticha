// Administration with Matrix Authentication Service: calls to the MAS admin API (/api/admin/v1, JSON:API)
import { describe, it, expect, vi } from "vitest";
import { MasAdminApi } from "../../src/masadmin.js";

const ok = (body = {}) => vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(body) }));
const user = (id, username) => ({ type: "user", id, attributes: { username, admin: false }, meta: { page: { cursor: "c" + id } } });

describe("MAS admin API", () => {
  it("base address from the issuer (with or without trailing slash, with a path)", () => {
    expect(new MasAdminApi("https://auth.example.com/", "t").base).toBe("https://auth.example.com/api/admin/v1/");
    expect(new MasAdminApi("https://example.com/auth", "t").base).toBe("https://example.com/auth/api/admin/v1/");
  });
  it("lists: JSON:API resources flattened, cursor pagination, count, filters", async () => {
    const f = ok({ meta: { count: 3 }, data: [user("U1", "alice"), user("U2", "bob")] });
    const api = new MasAdminApi("https://auth/", "tok", f);
    const r = await api.list("users", { first: 2, filters: { search: "a", status: undefined } });
    expect(r).toEqual({ items: [{ id: "U1", username: "alice", admin: false }, { id: "U2", username: "bob", admin: false }], next: "cU2", total: 3 });
    const url = new URL(f.mock.calls[0][0]);
    expect(url.pathname).toBe("/api/admin/v1/users");
    expect(Object.fromEntries(url.searchParams)).toEqual({ "page[first]": "2", count: "true", "filter[search]": "a" });
    expect(f.mock.calls[0][1]).toMatchObject({ method: "GET", headers: { Authorization: "Bearer tok", Accept: "application/json" } });
    expect((await new MasAdminApi("https://auth/", "t", ok({ data: [user("U1", "a")] })).list("users")).next).toBeNull();   // last page
  });
  it("user by username: null when unknown; other errors kept with MAS's messages", async () => {
    expect(await new MasAdminApi("https://auth/", "t", vi.fn(async () => ({ ok: false, status: 404, text: async () => "{}" }))).userByUsername("x")).toBeNull();
    const err = vi.fn(async () => ({ ok: false, status: 403, text: async () => JSON.stringify({ errors: [{ title: "Missing scope" }] }) }));
    await expect(new MasAdminApi("https://auth/", "t", err).userByUsername("x")).rejects.toMatchObject({ status: 403, message: "Missing scope" });
  });
  it("expired token: renewed once", async () => {
    let n = 0;
    const f = vi.fn(async () => (++n === 1 ? { ok: false, status: 401, text: async () => "" } : { ok: true, status: 200, text: async () => '{"data":{"id":"U1","attributes":{}}}' }));
    const refresh = vi.fn(async () => "new");
    await new MasAdminApi("https://auth/", "old", f, refresh).lock("U1");
    expect(f.mock.calls[1][1].headers.Authorization).toBe("Bearer new");
  });

  const cases = [
    [(a) => a.version(), "GET", "version"],
    [(a) => a.siteConfig(), "GET", "site-config"],
    [(a) => a.listUsers({ search: "bo", status: "active" }), "GET", "users"],
    [(a) => a.userByUsername("al ice"), "GET", "users/by-username/al%20ice"],
    [(a) => a.createUser("jane", "Jane"), "POST", "users", { username: "jane", displayname: "Jane" }],
    [(a) => a.createUser("jane"), "POST", "users", { username: "jane" }],
    [(a) => a.setPassword("U1", "pw"), "POST", "users/U1/set-password", { password: "pw" }],
    [(a) => a.setAdmin("U1", true), "POST", "users/U1/set-admin", { admin: true }],
    [(a) => a.lock("U1"), "POST", "users/U1/lock"],
    [(a) => a.unlock("U1"), "POST", "users/U1/unlock"],
    [(a) => a.deactivate("U1"), "POST", "users/U1/deactivate", { skip_erase: true }],
    [(a) => a.deactivate("U1", true), "POST", "users/U1/deactivate", { skip_erase: false }],
    [(a) => a.reactivate("U1"), "POST", "users/U1/reactivate"],
    [(a) => a.sessions("compat", "U1"), "GET", "compat-sessions", null, { "filter[user]": "U1", "filter[status]": "active" }],
    [(a) => a.sessions("oauth2", "U1"), "GET", "oauth2-sessions", null, { "filter[user]": "U1" }],
    [(a) => a.sessions("personal", "U1"), "GET", "personal-sessions", null, { "filter[owner_user]": "U1" }],
    [(a) => a.sessions("user", "U1", { status: "finished" }), "GET", "user-sessions", null, { "filter[status]": "finished" }],
    [(a) => a.finishSession("compat", "S1"), "POST", "compat-sessions/S1/finish"],
    [(a) => a.finishSession("oauth2", "S1"), "POST", "oauth2-sessions/S1/finish"],
    [(a) => a.finishSession("user", "S1"), "POST", "user-sessions/S1/finish"],
    [(a) => a.finishSession("personal", "S1"), "POST", "personal-sessions/S1/revoke"],
    [(a) => a.oauth2Client("C1"), "GET", "oauth2-clients/C1"],
    [(a) => a.emails("U1"), "GET", "user-emails", null, { "filter[user]": "U1" }],
    [(a) => a.addEmail("U1", "a@b.c"), "POST", "user-emails", { user_id: "U1", email: "a@b.c" }],
    [(a) => a.deleteEmail("E1"), "DELETE", "user-emails/E1"],
    [(a) => a.links("U1"), "GET", "upstream-oauth-links", null, { "filter[user]": "U1" }],
    [(a) => a.deleteLink("L1"), "DELETE", "upstream-oauth-links/L1"],
    [(a) => a.providers(), "GET", "upstream-oauth-providers"],
    [(a) => a.registrationTokens({ valid: true }), "GET", "user-registration-tokens", null, { "filter[valid]": "true" }],
    [(a) => a.createRegistrationToken({ usage_limit: 3 }), "POST", "user-registration-tokens", { usage_limit: 3 }],
    [(a) => a.revokeRegistrationToken("T1"), "POST", "user-registration-tokens/T1/revoke"],
    [(a) => a.revokeRegistrationToken("T1", false), "POST", "user-registration-tokens/T1/unrevoke"],
  ];
  it.each(cases.map((c, i) => [i, ...c]))("call %i", async (_i, call, method, path, body, query) => {
    const f = ok({ data: [] });
    await call(new MasAdminApi("https://auth/", "t", f));
    const [url, opts] = f.mock.calls[0];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://auth/api/admin/v1/" + path);
    expect(opts.method).toBe(method);
    if (body) expect(JSON.parse(opts.body)).toEqual(body); else expect(opts.body).toBeUndefined();
    for (const [k, v] of Object.entries(query || {})) expect(u.searchParams.get(k)).toBe(v);
  });
});
