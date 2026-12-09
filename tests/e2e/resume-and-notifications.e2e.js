// End-to-end regression tests:
//  - close the window then start again: resume from the local cache (not a full resync)
//  - "Busy" status: no notification
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, sendAs, quitLikeUser } from "./helpers.js";

/** Replaces system notifications with a recorder (in the page). */
const spyNotifications = (page) => page.evaluate(() => {
  window.__notifs = [];
  window.Notification = class { constructor(title, o) { window.__notifs.push({ title, body: o?.body }); } };
});


describe("resume after quitting Pticha", () => {
  let s, profile;
  afterAll(async () => { await s?.close(); s?.cleanup(); });

  it("the second start resumes from the local cache, without a burst of notifications or duplicate requests", async () => {
    s = await launch();
    profile = s.dir;
    await login(s.page, fx().users.alice);
    await expect.poll(() => s.page.getAttribute("#sync-state", "data-cache"), { timeout: 30000 }).toBe("0");   // 1st sign-in: full sync
    await s.page.waitForTimeout(1500);
    await quitLikeUser(s);

    // message received while Pticha is closed
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: "received while closed" });

    s = await launch({ profile });
    // spy installed before the interface starts (reload), counter of requests sent to the server
    await s.page.context().addInitScript(() => {
      window.__notifs = [];
      window.Notification = class { constructor(title, o) { window.__notifs.push({ title, body: o?.body }); } };
    });
    const presence = [], refused = [];
    // status updates accepted by the server (an attempt refused by its rate limit is retried: expected)
    s.page.on("response", (r) => {
      if (r.request().method() === "PUT" && r.url().includes("/presence/") && r.ok()) presence.push(r.url());
      if (r.status() === 429) refused.push(r.url());
    });
    await s.page.reload();

    await expect.poll(() => s.page.getAttribute("#sync-state", "data-cache"), { timeout: 30000 }).toBe("1");
    const item = s.page.locator("#room-list .sb-item", { hasText: `team-${fx().run}` });
    await expect.poll(() => item.locator(".badge").count(), { timeout: 20000 }).toBeGreaterThan(0);   // the message is there
    await expect.poll(() => presence.length, { timeout: 20000 }).toBe(1);
    await s.page.waitForTimeout(2000);
    expect(presence).toHaveLength(1);                                                // status sent (accepted) only once
    // no "too many requests" refusal (except status: the test reload closely follows the 1st start)
    expect(refused.filter((u) => !u.includes("/presence/"))).toEqual([]);
    expect(await s.page.evaluate(() => window.__notifs)).toEqual([]);                // no burst at start-up
    expect(s.errors).toEqual([]);
  });
});

describe("\"Busy\" status", () => {
  let s;
  beforeAll(async () => {
    s = await launch();
    await login(s.page, fx().users.alice);
    await spyNotifications(s.page);
  });
  afterAll(async () => { await s?.close(); s?.cleanup(); });

  const setStatus = async (label) => {
    await s.page.click("#nb-me");
    await s.page.click(`#ctxmenu >> text=${label}`);
  };
  const receive = async (text) => {
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: text });
    await expect.poll(() => s.page.textContent("#room-list"), { timeout: 15000 }).toBeTruthy();
  };

  it("online: a received message triggers a notification (control)", async () => {
    await setStatus("Online");
    await receive("online control");
    await expect.poll(() => s.page.evaluate(() => window.__notifs.map((n) => n.body)), { timeout: 15000 }).toContain("online control");
  });

  it("busy: the status reaches the server despite its rate limit", async () => {
    await setStatus("Busy");
    const presenceOnServer = async () => (await (await fetch(`${fx().hs}/_matrix/client/v3/presence/${encodeURIComponent(fx().users.alice.userId)}/status`,
      { headers: { Authorization: "Bearer " + fx().users.bob.token } })).json());
    await expect.poll(async () => (await presenceOnServer()).status_msg, { timeout: 40000, interval: 1000 }).toBe("Busy");
  });

  it("busy: no notification", async () => {
    await s.page.evaluate(() => { window.__notifs = []; });
    await receive("do not disturb");
    // the message did arrive (the room moves up with a badge) but nothing was notified
    await expect.poll(() => s.page.locator("#room-list .sb-item", { hasText: `team-${fx().run}` }).locator(".badge").count(), { timeout: 15000 }).toBeGreaterThan(0);
    await s.page.waitForTimeout(1500);
    expect(await s.page.evaluate(() => window.__notifs)).toEqual([]);
  });

  it("busy: a direct mention still triggers a notification", async () => {
    await s.page.evaluate(() => { window.__notifs = []; });
    await sendAs(fx().users.bob, fx().rooms.general,
      { msgtype: "m.text", body: "Alice, can you approve?", "m.mentions": { user_ids: [fx().users.alice.userId] } });
    await expect.poll(() => s.page.evaluate(() => window.__notifs.map((n) => n.body)), { timeout: 15000 }).toContain("Alice, can you approve?");
  });

  it("busy: a direct message still triggers a notification", async () => {
    await s.page.evaluate(() => { window.__notifs = []; });
    await sendAs(fx().users.bob, fx().rooms.dm, { msgtype: "m.text", body: "direct message while Busy" });
    await expect.poll(() => s.page.evaluate(() => window.__notifs.map((n) => n.body)), { timeout: 15000 }).toContain("direct message while Busy");
  });

  it("busy: a whole-room mention (@room) stays silent", async () => {
    await s.page.evaluate(() => { window.__notifs = []; });
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: "@room general announcement", "m.mentions": { room: true } });
    await expect.poll(() => s.page.textContent("#room-list"), { timeout: 15000 }).toContain("general announcement").catch(() => {});
    await s.page.waitForTimeout(2000);
    expect(await s.page.evaluate(() => window.__notifs)).toEqual([]);
  });
});
