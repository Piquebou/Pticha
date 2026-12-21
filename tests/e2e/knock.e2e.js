// Requests to join ("ask to join" rooms) and room access settings: request from the directory, banner and review
// for the moderator, access changed in "Edit room"
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, axeViolations } from "./helpers.js";

const q = encodeURIComponent;
const get = (user, path) => fetch(fx().hs + path, { headers: { Authorization: "Bearer " + user.token } }).then((r) => r.json());
const memberOf = (roomId, userId) => get(fx().users.bob, `/_matrix/client/v3/rooms/${q(roomId)}/state/m.room.member/${q(userId)}`);
let roomId, s;
const name = () => `knock-${fx().run}`;

beforeAll(async () => {
  const r = await fetch(`${fx().hs}/_matrix/client/v3/createRoom`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + fx().users.bob.token },
    body: JSON.stringify({ name: name(), preset: "private_chat", visibility: "public", initial_state: [{ type: "m.room.join_rules", state_key: "", content: { join_rule: "knock" } }] }) });
  roomId = (await r.json()).room_id;
  // recent Synapse versions only let server administrators publish to the directory: root publishes the room
  const pub = await fetch(`${fx().hs}/_matrix/client/v3/directory/list/room/${q(roomId)}`, { method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + fx().users.root.token }, body: JSON.stringify({ visibility: "public" }) });
  if (!pub.ok) throw new Error("publication: " + pub.status + " " + await pub.text());
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("requests to join", () => {
  it("from the directory, \"Ask to join\" sends a request with a message", async () => {
    s = await launch();
    await login(s.page, fx().users.dave);
    await s.page.click("#nb-directory");
    await s.page.fill(".modal input[placeholder='Search']", name());
    const row = s.page.locator(".modal .dir-row", { hasText: name() });
    await row.locator("button", { hasText: "Ask to join" }).click({ timeout: 20000 });
    await s.page.fill('.modal input[aria-label="Message"]', "let me in please");
    await s.page.click(".modal footer >> text=Send the request");
    await expect.poll(async () => (await memberOf(roomId, fx().users.dave.userId)).membership, { timeout: 15000 }).toBe("knock");
    expect((await memberOf(roomId, fx().users.dave.userId)).reason).toBe("let me in please");
    expect(s.errors).toEqual([]);
    await s.close(); s.cleanup(); s = null;
  });
  it("the moderator sees the request in the room and accepts it: the person is invited", async () => {
    s = await launch();
    await login(s.page, fx().users.bob);
    await roomItem(s.page, name()).click();
    await expect.poll(() => s.page.textContent("#knock-banner").catch(() => ""), { timeout: 20000 }).toContain("1 request to join");
    expect(await axeViolations(s.page)).toEqual([]);                                             // banner
    await s.page.click("#knock-banner >> text=Review");
    const row = s.page.locator(".knock-list .dir-row", { hasText: fx().users.dave.userId });
    await row.waitFor();
    expect(await axeViolations(s.page)).toEqual([]);                                             // review
    expect(await row.textContent()).toContain("let me in please");
    await row.locator("button", { hasText: "Accept" }).click();
    await expect.poll(async () => (await memberOf(roomId, fx().users.dave.userId)).membership, { timeout: 15000 }).toBe("invite");
    await s.page.locator(".knock-list .empty").waitFor({ timeout: 15000 });
    await s.page.click('.modal footer button:has-text("Close")');
    await expect.poll(() => s.page.locator("#knock-banner.hidden").count()).toBe(1);
  });
  it("\"Edit room\": invited people only, no longer published, main address, announcements only", async () => {
    await s.page.click("#tb-more");
    await s.page.click("#ctxmenu >> text=Edit room");
    await s.page.selectOption('.modal select[aria-label="Who can join"]', "invite");
    const pub = s.page.locator(".modal label.toggle-row:has-text('Published in the room directory') input");
    await expect.poll(() => pub.isDisabled()).toBe(false);
    expect(await pub.isChecked()).toBe(true);
    await pub.uncheck();
    await s.page.fill('.modal input[aria-label="Main address"]', name());
    await s.page.selectOption('.modal select[aria-label="Who can send messages"]', "50");
    await s.page.click(".modal footer .btn.primary");
    await expect.poll(async () => (await get(fx().users.bob, `/_matrix/client/v3/rooms/${q(roomId)}/state/m.room.join_rules/`)).join_rule, { timeout: 15000 }).toBe("invite");
    await expect.poll(async () => (await get(fx().users.bob, `/_matrix/client/v3/directory/list/room/${q(roomId)}`)).visibility, { timeout: 15000 }).toBe("private");
    await expect.poll(async () => (await get(fx().users.bob, `/_matrix/client/v3/rooms/${q(roomId)}/state/m.room.canonical_alias/`)).alias, { timeout: 15000 }).toBe(`#${name()}:localhost`);
    expect((await get(fx().users.bob, `/_matrix/client/v3/rooms/${q(roomId)}/state/m.room.power_levels/`)).events_default).toBe(50);
    expect(s.errors).toEqual([]);
  });
});
