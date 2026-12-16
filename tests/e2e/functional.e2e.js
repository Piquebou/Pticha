// End-to-end functional tests: the real application against a real Matrix server
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, accountData, sendAs } from "./helpers.js";

let s;
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.alice); });
afterAll(async () => { await s?.close(); s?.cleanup(); });

const composer = "#composer-area textarea";
const lastBody = () => s.page.locator("#timeline .m-body").last();
// other test files write to the same room at the same time: target a given message, never "the last one"
const msgWith = (text) => s.page.locator("#timeline .msg:not(.system)[data-id]").filter({ has: s.page.locator(".m-body", { hasText: text }) }).last();

describe("sign-in and conversation list", () => {
  it("signs the user in and shows their rooms", async () => {
    expect(await s.page.textContent("#home-server")).toContain(fx().users.alice.userId);
    expect(await roomItem(s.page, `team-${fx().run}`).count()).toBe(1);
  });
});

describe("messages", () => {
  beforeAll(async () => { await roomItem(s.page, `team-${fx().run}`).click(); await s.page.waitForSelector(composer); });

  it("formatting: *bold*, _italic_, ~strikethrough~, `code`", async () => {
    await s.page.fill(composer, "Test *bold* _italic_ ~struck~ `code`");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => lastBody().innerHTML(), { timeout: 15000 }).toContain("<strong>bold</strong>");
    const html = await lastBody().innerHTML();
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<del>struck</del>");
    expect(html).toContain("<code>code</code>");
  });

  it("code block with syntax highlighting and Copy button", async () => {
    await s.page.fill(composer, "```js\nconst greet = (n) => `Hello ${n}`;\n```");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator("#timeline pre code.hljs").count(), { timeout: 15000 }).toBeGreaterThan(0);
    expect(await s.page.locator("#timeline pre .hljs-keyword").count()).toBeGreaterThan(0);
    expect(await s.page.locator("#timeline pre .copy-code").count()).toBeGreaterThan(0);
  });

  it("mention through autocompletion: pill to the user", async () => {
    const bob = fx().users.bob;
    await s.page.fill(composer, "");
    await s.page.type(composer, "Hi @" + bob.name.slice(0, 6));
    await s.page.locator("#popover:not(.hidden)", { hasText: bob.name }).waitFor();   // bob listed (members may still be loading)
    await s.page.keyboard.press("Enter");
    await s.page.type(composer, "did you see?");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => msgWith("did you see?").locator("a.pill").getAttribute("data-mx").catch(() => null), { timeout: 15000 }).toBe(bob.userId);
  });

  it("thread: reply, \"1 reply\" summary and thread list", async () => {
    const root = msgWith("did you see?");
    await expect.poll(() => root.getAttribute("data-id"), { timeout: 15000 }).toMatch(/^\$/);
    await root.hover();
    await root.locator('.m-toolbar button[title="Reply in thread"]').click();
    await s.page.fill("#contextbar textarea", "Reply in the thread");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => root.textContent(), { timeout: 15000 }).toContain("1 reply");
    await s.page.click("#tb-threads");
    await expect.poll(() => s.page.locator(".thread-row").count(), { timeout: 15000 }).toBeGreaterThan(0);
  });

  it("reaction on a message", async () => {
    await s.page.click("#cb-close").catch(() => {});
    const msg = msgWith("did you see?");
    await msg.hover();
    await msg.locator('.m-toolbar button[title="Add a reaction"]').click();
    // every emoji column is visible: no horizontal scrollbar
    const grid = await s.page.locator(".emoji-grid").evaluate((g) => ({ sw: g.scrollWidth, cw: g.clientWidth }));
    expect(grid.sw).toBeLessThanOrEqual(grid.cw);
    await s.page.click(".emoji-grid button >> nth=0");
    await expect.poll(() => msg.locator(".reaction.mine").count(), { timeout: 15000 }).toBeGreaterThan(0);
  });
});

describe("read receipts", () => {
  it("the avatar of each reader is shown under the last message they have read", async () => {
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.fill(composer, "who read this?");
    await s.page.keyboard.press("Enter");
    const msg = msgWith("who read this?");
    await expect.poll(() => msg.getAttribute("data-id"), { timeout: 15000 }).toMatch(/^\$/);
    const id = await msg.getAttribute("data-id");
    const bob = fx().users.bob;
    const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/receipt/m.read/${encodeURIComponent(id)}`,
      { method: "POST", headers: { Authorization: "Bearer " + bob.token, "Content-Type": "application/json" }, body: "{}" });
    expect(r.ok).toBe(true);
    await expect.poll(() => msg.locator(".m-readers").getAttribute("aria-label").catch(() => ""), { timeout: 15000 }).toContain(bob.name);
    expect(await msg.locator(".m-readers .avatar").count()).toBeGreaterThan(0);
  });
});

describe("whole-room mentions (@room, @all, @here)", () => {
  const plOf = async (roomId, token) => (await (await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.power_levels`,
    { headers: { Authorization: "Bearer " + token } })).json());
  const warning = "You are not allowed to notify the whole room here";

  it("a member without the right is warned while typing (the server would ignore it silently)", async () => {
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.fill(composer, "@all meeting at 3");
    await expect.poll(() => s.page.textContent("#composer-area .composer-hint")).toContain(warning);
    // the room administrator (bob) lets everyone notify the whole room: no more warning
    const pl = await plOf(fx().rooms.general, fx().users.bob.token);
    const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/state/m.room.power_levels/`, { method: "PUT",
      headers: { Authorization: "Bearer " + fx().users.bob.token, "Content-Type": "application/json" }, body: JSON.stringify({ ...pl, notifications: { room: 0 } }) });
    expect(r.ok).toBe(true);
    await s.page.fill(composer, "");
    await expect.poll(async () => { await s.page.fill(composer, "@all meeting at 3 "); return s.page.textContent("#composer-area .composer-hint"); }, { timeout: 15000 }).not.toContain(warning);
    await s.page.fill(composer, "");
  });

  it("@room from a member allowed by the room setting: message highlighted and red pill; not allowed: neither", async () => {
    const setRoomLevel = async (level) => {
      const pl = await plOf(fx().rooms.general, fx().users.bob.token);
      const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/state/m.room.power_levels/`, { method: "PUT",
        headers: { Authorization: "Bearer " + fx().users.bob.token, "Content-Type": "application/json" }, body: JSON.stringify({ ...pl, notifications: { room: level } }) });
      expect(r.ok).toBe(true);
    };
    const shown = (text) => msgWith(text);
    await setRoomLevel(0);                                                     // everyone (carol is a simple member)
    await sendAs(fx().users.carol, fx().rooms.general, { msgtype: "m.text", body: "@room lunch is ready", "m.mentions": { room: true } });
    await expect.poll(() => shown("lunch is ready").getAttribute("class").catch(() => ""), { timeout: 15000 }).toContain("mention");
    expect(await shown("lunch is ready").locator(".m-body span.pill.room-mention.me").textContent()).toBe("@room");
    await setRoomLevel(50);                                                    // moderators only: carol's @room notifies nobody
    await sendAs(fx().users.carol, fx().rooms.general, { msgtype: "m.text", body: "@room coffee is ready", "m.mentions": { room: true } });
    await expect.poll(() => shown("coffee is ready").count(), { timeout: 15000 }).toBe(1);
    await s.page.waitForTimeout(500);
    expect(await shown("coffee is ready").getAttribute("class")).not.toContain("mention");
    expect(await shown("coffee is ready").locator(".m-body span.pill.room-mention").count()).toBe(1);
    expect(await shown("coffee is ready").locator(".m-body span.pill.room-mention.me").count()).toBe(0);
  });

  it("room created in pticha: everyone may notify the whole room; \"Edit room\" restricts it to moderators", async () => {
    const name = `allhands-${fx().run}`;
    await s.page.click("#nb-create");
    await s.page.click('#ctxmenu >> text="Room"');
    await s.page.fill(".modal input[placeholder='room-name']", name);
    await s.page.click(".modal footer .btn.primary");
    await expect.poll(() => s.page.textContent("#rh-name").catch(() => ""), { timeout: 20000 }).toContain(name);
    const roomId = await s.page.evaluate((n) => [...document.querySelectorAll("#room-list .sb-item")].find((i) => i.textContent.includes(n))?.dataset.room, name);
    await expect.poll(async () => (await plOf(roomId, fx().users.alice.token)).notifications?.room, { timeout: 15000 }).toBe(0);
    await s.page.click("#tb-more");
    await s.page.click("#ctxmenu >> text=Edit room");
    await s.page.selectOption('.modal select[aria-label="Who can notify the whole room"]', "50");
    await s.page.click(".modal footer .btn.primary");
    await expect.poll(async () => (await plOf(roomId, fx().users.alice.token)).notifications?.room, { timeout: 15000 }).toBe(50);
  });
});

describe("appearance", () => {
  it("the dark theme applies and is saved in the Matrix profile", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Switch to dark theme");
    expect(await s.page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    await expect.poll(async () => (await accountData(fx().users.alice, "io.github.piquebou.pticha.theme"))?.mode, { timeout: 15000 }).toBe("dark");
  });
});

describe("stability", () => {
  it("no JavaScript error during the run", () => {
    expect(s.errors).toEqual([]);
  });
});
