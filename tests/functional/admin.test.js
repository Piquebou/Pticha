// Administration panel: calls to the Synapse admin API
import { describe, it, expect, vi } from "vitest";
import { AdminApi, AdminError, generatePassword, userBadges, parseMxc, humanSize, parseCsv, csvBool } from "../../src/admin.js";

const fakeFetch = (status = 200, body = {}) => vi.fn(async () => ({ ok: status < 400, status, text: async () => JSON.stringify(body) }));

describe("admin API", () => {
  it("requests: address, method, token, JSON body, encoded identifiers", async () => {
    const f = fakeFetch(200, { admin: true });
    const api = new AdminApi("https://hs.example.com/", "tok", f);
    expect(await api.isAdmin("@a:b.c")).toBe(true);
    expect(f.mock.calls[0][0]).toBe("https://hs.example.com/_synapse/admin/v1/users/%40a%3Ab.c/admin");
    expect(f.mock.calls[0][1]).toMatchObject({ method: "GET", cache: "no-store", headers: { Authorization: "Bearer tok" } });
    await api.deactivate("@a:b.c", true);
    expect(f.mock.calls[1][1]).toMatchObject({ method: "POST", body: JSON.stringify({ erase: true }) });
    await api.deleteRoom("!r:b.c", { block: true });
    expect(f.mock.calls[2][0]).toBe("https://hs.example.com/_synapse/admin/v2/rooms/!r%3Ab.c");
    expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ block: true, purge: true });
    await api.shadowBan("@a:b.c", false);
    expect(f.mock.calls[3][1]).toMatchObject({ method: "DELETE" });
    expect(f.mock.calls[3][1].body).toBeUndefined();
  });
  it("lists: query parameters, empty ones left out", async () => {
    const f = fakeFetch(200, { users: [], total: 0 });
    await new AdminApi("https://hs", "t", f).listUsers({ from: 50, name: "ali" });
    const url = new URL(f.mock.calls[0][0]);
    expect(url.pathname).toBe("/_synapse/admin/v2/users");
    expect(Object.fromEntries(url.searchParams)).toEqual({ from: "50", limit: "50", name: "ali", deactivated: "true", guests: "false", order_by: "name", dir: "f" });
    await new AdminApi("https://hs", "t", f).listRooms({ search: "" });
    expect(new URL(f.mock.calls[1][0]).searchParams.has("search_term")).toBe(false);
  });
  it("errors: status and Matrix error code", async () => {
    const api = new AdminApi("https://hs", "t", fakeFetch(403, { errcode: "M_FORBIDDEN", error: "You are not a server admin" }));
    await expect(api.serverVersion()).rejects.toMatchObject({ status: 403, errcode: "M_FORBIDDEN", message: "You are not a server admin" });
    await expect(new AdminApi("https://hs", "t", vi.fn(async () => ({ ok: false, status: 502, text: async () => "<html>" }))).serverVersion()).rejects.toBeInstanceOf(AdminError);
  });
});

describe("admin API: every call (method, path, body)", () => {
  const U = "@u:hs", R = "!r:hs", u = "%40u%3Ahs", r = "!r%3Ahs";
  const cases = [
    [(a) => a.serverVersion(), "GET", "/_synapse/admin/v1/server_version"],
    [(a) => a.backgroundUpdates(), "GET", "/_synapse/admin/v1/background_updates/status"],
    [(a) => a.scheduledTasks(), "GET", "/_synapse/admin/v1/scheduled_tasks"],
    [(a) => a.getUser(U), "GET", `/_synapse/admin/v2/users/${u}`],
    [(a) => a.putUser(U, { displayname: "U" }), "PUT", `/_synapse/admin/v2/users/${u}`, { displayname: "U" }],
    [(a) => a.devices(U), "GET", `/_synapse/admin/v2/users/${u}/devices`],
    [(a) => a.renameDevice(U, "D1", "Laptop"), "PUT", `/_synapse/admin/v2/users/${u}/devices/D1`, { display_name: "Laptop" }],
    [(a) => a.deleteDevice(U, "D1"), "DELETE", `/_synapse/admin/v2/users/${u}/devices/D1`],
    [(a) => a.joinedRooms(U), "GET", `/_synapse/admin/v1/users/${u}/joined_rooms`],
    [(a) => a.reactivate(U, "pw"), "PUT", `/_synapse/admin/v2/users/${u}`, { deactivated: false, password: "pw" }],
    [(a) => a.reactivate(U), "PUT", `/_synapse/admin/v2/users/${u}`, { deactivated: false }],
    [(a) => a.setAdmin(U, true), "PUT", `/_synapse/admin/v1/users/${u}/admin`, { admin: true }],
    [(a) => a.suspend(U, true), "PUT", `/_synapse/admin/v1/suspend/${u}`, { suspend: true }],
    [(a) => a.shadowBan(U, true), "POST", `/_synapse/admin/v1/users/${u}/shadow_ban`, {}],
    [(a) => a.resetPassword(U, "pw", false), "POST", `/_synapse/admin/v1/reset_password/${u}`, { new_password: "pw", logout_devices: false }],
    [(a) => a.getRoom(R), "GET", `/_synapse/admin/v1/rooms/${r}`],
    [(a) => a.roomMembers(R), "GET", `/_synapse/admin/v1/rooms/${r}/members`],
    [(a) => a.blockStatus(R), "GET", `/_synapse/admin/v1/rooms/${r}/block`],
    [(a) => a.setBlocked(R, true), "PUT", `/_synapse/admin/v1/rooms/${r}/block`, { block: true }],
    [(a) => a.deleteRoom(R, { purge: false, message: "bye" }), "DELETE", `/_synapse/admin/v2/rooms/${r}`, { block: false, purge: false, message: "bye" }],
    [(a) => a.deleteStatus("x1"), "GET", "/_synapse/admin/v2/rooms/delete_status/x1"],
    [(a) => a.purgeHistory(R, 123), "POST", `/_synapse/admin/v1/purge_history/${r}`, { purge_up_to_ts: 123, delete_local_events: false }],
    [(a) => a.purgeStatus("p1"), "GET", "/_synapse/admin/v1/purge_history_status/p1"],
    [(a) => a.joinUser("#a:hs", U), "POST", "/_synapse/admin/v1/join/%23a%3Ahs", { user_id: U }],
    [(a) => a.makeRoomAdmin(R, U), "POST", `/_synapse/admin/v1/rooms/${r}/make_room_admin`, { user_id: U }],
    [(a) => a.listReports({ userId: U }), "GET", "/_synapse/admin/v1/event_reports"],
    [(a) => a.getReport("12"), "GET", "/_synapse/admin/v1/event_reports/12"],
    [(a) => a.deleteReport("12"), "DELETE", "/_synapse/admin/v1/event_reports/12"],
    [(a) => a.redactUserEvents(U, [R], "spam"), "POST", `/_synapse/admin/v1/user/${u}/redact`, { rooms: [R], reason: "spam" }],
    [(a) => a.redactUserEvents(U), "POST", `/_synapse/admin/v1/user/${u}/redact`, { rooms: [] }],
    [(a) => a.userMedia(U), "GET", `/_synapse/admin/v1/users/${u}/media`],
    [(a) => a.roomMedia(R), "GET", `/_synapse/admin/v1/room/${r}/media`],
    [(a) => a.quarantineMedia("hs", "abc"), "POST", "/_synapse/admin/v1/media/quarantine/hs/abc", {}],
    [(a) => a.quarantineMedia("hs", "abc", false), "POST", "/_synapse/admin/v1/media/unquarantine/hs/abc", {}],
    [(a) => a.quarantineRoomMedia(R), "POST", `/_synapse/admin/v1/room/${r}/media/quarantine`, {}],
    [(a) => a.quarantineUserMedia(U), "POST", `/_synapse/admin/v1/user/${u}/media/quarantine`, {}],
    [(a) => a.protectMedia("abc"), "POST", "/_synapse/admin/v1/media/protect/abc", {}],
    [(a) => a.protectMedia("abc", false), "POST", "/_synapse/admin/v1/media/unprotect/abc", {}],
    [(a) => a.deleteMedia("hs", "abc"), "DELETE", "/_synapse/admin/v1/media/hs/abc"],
    [(a) => a.deleteUserMedia(U), "DELETE", `/_synapse/admin/v1/users/${u}/media`],
    [(a) => a.purgeRemoteMediaCache(99), "POST", "/_synapse/admin/v1/purge_media_cache", {}],
    [(a) => a.usersMediaStats(), "GET", "/_synapse/admin/v1/statistics/users/media"],
    [(a) => a.roomsDatabaseStats(), "GET", "/_synapse/admin/v1/statistics/database/rooms"],
    [(a) => a.listDestinations({ search: "x" }), "GET", "/_synapse/admin/v1/federation/destinations"],
    [(a) => a.destinationRooms("other.org"), "GET", "/_synapse/admin/v1/federation/destinations/other.org/rooms"],
    [(a) => a.resetDestination("other.org"), "POST", "/_synapse/admin/v1/federation/destinations/other.org/reset_connection", {}],
    [(a) => a.listRegistrationTokens(), "GET", "/_synapse/admin/v1/registration_tokens"],
    [(a) => a.createRegistrationToken({ uses_allowed: 3 }), "POST", "/_synapse/admin/v1/registration_tokens/new", { uses_allowed: 3 }],
    [(a) => a.updateRegistrationToken("tok", { uses_allowed: null }), "PUT", "/_synapse/admin/v1/registration_tokens/tok", { uses_allowed: null }],
    [(a) => a.deleteRegistrationToken("tok"), "DELETE", "/_synapse/admin/v1/registration_tokens/tok"],
    [(a) => a.getRatelimit(U), "GET", `/_synapse/admin/v1/users/${u}/override_ratelimit`],
    [(a) => a.setRatelimit(U, 0, 0), "POST", `/_synapse/admin/v1/users/${u}/override_ratelimit`, { messages_per_second: 0, burst_count: 0 }],
    [(a) => a.clearRatelimit(U), "DELETE", `/_synapse/admin/v1/users/${u}/override_ratelimit`],
    [(a) => a.getExperimentalFeatures(U), "GET", `/_synapse/admin/v1/experimental_features/${u}`],
    [(a) => a.setExperimentalFeatures(U, { msc3026: true }), "PUT", `/_synapse/admin/v1/experimental_features/${u}`, { features: { msc3026: true } }],
    [(a) => a.accountData(U), "GET", `/_synapse/admin/v1/users/${u}/accountdata`],
    [(a) => a.roomMessages(R, { from: "t1" }), "GET", `/_synapse/admin/v1/rooms/${r}/messages`],
    [(a) => a.roomContext(R, "$e"), "GET", `/_synapse/admin/v1/rooms/${r}/context/%24e`],
    [(a) => a.timestampToEvent(R, 5), "GET", `/_synapse/admin/v1/rooms/${r}/timestamp_to_event`],
    [(a) => a.roomState(R), "GET", `/_synapse/admin/v1/rooms/${r}/state`],
  ];
  it.each(cases.map((c, i) => [i, ...c]))("call %i", async (_i, call, method, path, body) => {
    const f = fakeFetch(200, {});
    await call(new AdminApi("https://hs", "t", f));
    const [url, opts] = f.mock.calls[0];
    expect(new URL(url).pathname).toBe(path.replace(/%23/g, "%23"));
    expect(url.split("?")[0]).toBe("https://hs" + path);
    expect(opts.method).toBe(method);
    if (body) expect(JSON.parse(opts.body)).toEqual(body); else expect(opts.body).toBeUndefined();
  });
});

describe("media preview", () => {
  it("thumbnail with the admin token, no cache; null when unavailable", async () => {
    const blob = new Blob(["img"]);
    const f = vi.fn(async () => ({ ok: true, blob: async () => blob }));
    expect(await new AdminApi("https://hs", "t", f).mediaThumbnail("hs", "abc")).toBe(blob);
    expect(f.mock.calls[0][0]).toBe("https://hs/_matrix/client/v1/media/thumbnail/hs/abc?width=160&height=160&method=scale");
    expect(f.mock.calls[0][1]).toMatchObject({ cache: "no-store", headers: { Authorization: "Bearer t" } });
    expect(await new AdminApi("https://hs", "t", vi.fn(async () => ({ ok: false }))).mediaThumbnail("hs", "abc")).toBeNull();
  });
});

describe("admin token expiry", () => {
  it("401: token renewed once, then the request again; without renewal the error is kept", async () => {
    let calls = 0;
    const f = vi.fn(async (url, o) => (++calls === 1 ? { ok: false, status: 401, text: async () => '{"errcode":"M_UNKNOWN_TOKEN"}' } : { ok: true, status: 200, text: async () => JSON.stringify({ auth: o.headers.Authorization }) }));
    const refresh = vi.fn(async () => "new");
    expect(await new AdminApi("https://hs", "old", f, refresh).serverVersion()).toEqual({ auth: "Bearer new" });
    expect(refresh).toHaveBeenCalledTimes(1);
    await expect(new AdminApi("https://hs", "old", fakeFetch(401, { errcode: "M_UNKNOWN_TOKEN" })).serverVersion()).rejects.toMatchObject({ status: 401 });
  });
});

describe("helpers", () => {
  it("generated passwords: length, allowed characters, all different", () => {
    const a = generatePassword(), b = generatePassword();
    expect(a).toHaveLength(20);
    expect(a).toMatch(/^[A-Za-z0-9\-_.!?]+$/);
    expect(a).not.toBe(b);
  });
  it("Matrix media addresses and sizes", () => {
    expect(parseMxc("mxc://hs.example/AbC_1-2")).toEqual(["hs.example", "AbC_1-2"]);
    expect(parseMxc("https://x/y")).toBeNull();
    expect(parseMxc(null)).toBeNull();
    expect(humanSize(512)).toBe("512 B");
    expect(humanSize(1536)).toBe("1.5 KB");
    expect(humanSize(5 * 1024 ** 3, ["o", "Ko", "Mo", "Go", "To"])).toBe("5.0 Go");
  });
  it("CSV: header, commas or semicolons, quotes, CRLF, BOM, empty lines", () => {
    expect(parseCsv('\uFEFFUsername,Displayname,Admin\r\njane,"Doe, Jane",yes\r\n\r\n"bob","Bob ""B""",\n')).toEqual([
      { username: "jane", displayname: "Doe, Jane", admin: "yes" }, { username: "bob", displayname: 'Bob "B"', admin: "" }]);
    expect(parseCsv("id;password\n@a:b;x,y")).toEqual([{ id: "@a:b", password: "x,y" }]);
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("only,header")).toEqual([]);
    expect(parseCsv("a,b\n1")).toEqual([{ a: "1", b: "" }]);
    expect(["true", "Yes", "1", "oui", "sí", "x"].every(csvBool)).toBe(true);
    expect(["", "no", "0", "false", undefined].some(csvBool)).toBe(false);
  });
  it("account badges", () => {
    expect(userBadges({ admin: 1, deactivated: 1, shadow_banned: true, suspended: true, is_guest: 1, user_type: "bot" })).toEqual(["admin", "deactivated", "suspended", "shadow-banned", "guest", "bot"]);
    expect(userBadges({})).toEqual([]);
  });
});
