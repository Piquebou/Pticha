// Productivity: message search, keyboard shortcuts, drafts
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, sendAs } from "./helpers.js";

const composer = "#composer-area textarea";
const MOD = process.platform === "darwin" ? "Meta" : "Control";

describe("search and shortcuts (alice)", () => {
  let s;
  beforeAll(async () => { s = await launch(); await login(s.page, fx().users.alice); });
  afterAll(async () => { await s?.close(); s?.cleanup(); });

  it("Ctrl+F in a room: accent- and case-insensitive search, highlighted result, click → message highlighted", async () => {
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: "Quarterly caf\u00e9 review tomorrow" });
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.waitForSelector(composer);
    await expect.poll(() => s.page.locator("#timeline .m-body").allTextContents(), { timeout: 15000 }).toContain("Quarterly caf\u00e9 review tomorrow");
    await s.page.keyboard.press(`${MOD}+f`);
    await s.page.fill("input[type=search]", "CAFE");
    await expect.poll(() => s.page.locator(".search-hit mark").first().textContent(), { timeout: 15000 }).toBe("caf\u00e9");
    await s.page.locator(".search-hit").first().click();
    await expect.poll(() => s.page.locator("#timeline .msg.found").count(), { timeout: 15000 }).toBeGreaterThan(0);
  });

  it("Ctrl+Shift+F: search in every room, with the room name", async () => {
    await sendAs(fx().users.bob, fx().rooms.dm, { msgtype: "m.text", body: "The secret word is raspberry" });
    await s.page.keyboard.press(`${MOD}+Shift+f`);
    await s.page.fill("input[type=search]", "raspberry");
    await expect.poll(() => s.page.locator(".search-hit").count(), { timeout: 15000 }).toBeGreaterThan(0);
    expect(await s.page.locator(".search-hit .hit-room").first().textContent()).toMatch(/·/);
  });

  it("Ctrl+/: shortcut list", async () => {
    await s.page.keyboard.press("Escape");
    await s.page.keyboard.press(`${MOD}+/`);
    await expect.poll(() => s.page.textContent(".modal")).toContain("Keyboard shortcuts");
    expect(await s.page.locator(".modal kbd").count()).toBeGreaterThan(10);
    await s.page.click(".modal .btn.primary");
  });

  it("Alt+Shift+↓: next unread room; Shift+Escape: mark everything as read", async () => {
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: "new unread message" });
    await s.page.click("#nb-home");
    await expect.poll(() => s.page.locator("#room-list .sb-item.unread").count(), { timeout: 15000 }).toBeGreaterThan(0);
    await s.page.locator("#nb-home").focus();
    await s.page.keyboard.press("Alt+Shift+ArrowDown");
    await expect.poll(() => s.page.locator("#room-list .sb-item.active.unread, #room-list .sb-item.active").count(), { timeout: 10000 }).toBe(1);
    await s.page.click("#nb-home");                     // home first: otherwise the message arrives in the open room (read at once)
    await s.page.waitForSelector("#home:not(.hidden)");
    await sendAs(fx().users.bob, fx().rooms.dm, { msgtype: "m.text", body: "another unread" });
    // wait for that message (not just "an" unread room, which may already be unread)
    await expect.poll(() => s.page.locator(`#room-list .sb-item[data-room="${fx().rooms.dm}"]`).textContent(), { timeout: 15000 }).toContain("another unread");
    await s.page.keyboard.press("Shift+Escape");
    const badges = () => s.page.evaluate(() => [...document.querySelectorAll("#room-list .sb-item")].filter((n) => n.querySelector(".badge")).map((n) => n.getAttribute("aria-label") + " [" + n.querySelector(".badge").className + "]"));
    await expect.poll(badges, { timeout: 15000 }).toEqual([]);
  });

  it("draft: pencil in the list, text encrypted on disk", async () => {
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.fill(composer, "confidential draft in progress");
    await s.page.click("#nb-home");
    const item = roomItem(s.page, `team-${fx().run}`);
    await expect.poll(() => item.locator(".sb-draft").count(), { timeout: 10000 }).toBe(1);
    await expect.poll(() => s.page.evaluate(() => localStorage.getItem("pticha.drafts")), { timeout: 5000 }).toBeTruthy();
    const stored = await s.page.evaluate(() => localStorage.getItem("pticha.drafts"));
    expect(JSON.parse(stored)).toMatchObject({ v: 2 });
    expect(stored).not.toContain("confidential");
    // back in the room: the draft is restored
    await item.click();
    await expect.poll(() => s.page.inputValue(composer)).toBe("confidential draft in progress");
    await s.page.fill(composer, "");
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});

describe("search: going to the message found (alice)", () => {
  let s;
  const word = () => "needle" + fx().run.slice(-5);
  beforeAll(async () => {
    // the message searched, then enough messages after it to be far above the bottom of the room
    await sendAs(fx().users.bob, fx().rooms.dm, { msgtype: "m.text", body: `the ${word()} is here` });
    for (let i = 0; i < 40; i++) await sendAs(fx().users.bob, fx().rooms.dm, { msgtype: "m.text", body: `filler ${i}` });
    s = await launch();
    await login(s.page, fx().users.alice);
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.waitForSelector("#composer-area textarea");
  });
  afterAll(async () => { await s?.close(); s?.cleanup(); });
  const target = () => s.page.locator("#timeline .msg[data-id]").filter({ has: s.page.locator(".m-body", { hasText: word() }) });
  const inView = () => target().evaluate((n) => { const r = n.getBoundingClientRect(), t = document.querySelector("#timeline").getBoundingClientRect(); return r.top >= t.top && r.bottom <= t.bottom; });

  it("the search field has the focus as soon as the search opens", async () => {
    await s.page.keyboard.press(`${MOD}+Shift+F`);
    await s.page.waitForSelector("#contextbar input[type=search]");
    expect(await s.page.evaluate(() => document.activeElement?.matches("#contextbar input[type=search]"))).toBe(true);
  });
  it("a result of another room: the room opens on the message, highlighted and focused; the search stays open", async () => {
    await s.page.keyboard.type(word());
    const hit = s.page.locator("#contextbar .search-hit", { hasText: word() });
    await hit.click({ timeout: 20000 });
    await expect.poll(() => target().getAttribute("class").catch(() => ""), { timeout: 20000 }).toContain("found");
    expect(await inView()).toBe(true);
    expect(await target().evaluate((n) => document.activeElement === n)).toBe(true);
    expect(await s.page.inputValue("#contextbar input[type=search]")).toBe(word());       // query and results kept
  });
  it("the view stays on the message when the room is redrawn (new message, receipts)", async () => {
    await sendAs(fx().users.bob, fx().rooms.dm, { msgtype: "m.text", body: "a new message arrives" });
    await s.page.locator("#timeline .m-body", { hasText: "a new message arrives" }).waitFor({ timeout: 20000 });
    await s.page.waitForTimeout(800);
    expect(await inView()).toBe(true);
    expect(await target().getAttribute("class")).toContain("found");
  });
  it("\"Jump to new messages\" ends the highlight", async () => {
    await s.page.click("#jump-bottom");
    await expect.poll(() => target().getAttribute("class")).not.toContain("found");
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});

describe("search: nothing from an encrypted room is sent to the server (dave)", () => {
  let s;
  beforeAll(async () => { s = await launch(); await login(s.page, fx().users.dave); });
  afterAll(async () => { await s?.close(); s?.cleanup(); });

  it("server search only covers unencrypted rooms", async () => {
    const bodies = [];
    s.page.on("request", (r) => { if (r.url().includes("/_matrix/client/v3/search")) bodies.push(r.postData() || ""); });
    await s.page.keyboard.press(`${MOD}+Shift+f`);
    await s.page.fill("input[type=search]", "news");
    await expect.poll(() => s.page.locator(".search-hit").count(), { timeout: 20000 }).toBeGreaterThan(0);
    expect(bodies.length).toBeGreaterThan(0);
    const encrypted = await s.page.evaluate(() => [...document.querySelectorAll("#room-list .sb-item")].length);
    expect(encrypted).toBeGreaterThan(0);
    // room-009, -019… are encrypted: their IDs must not appear in the requests
    const encIds = fx().rooms.many.filter((_, i) => i % 10 === 9);
    for (const b of bodies) for (const id of encIds) expect(b).not.toContain(id);
    expect(await s.page.locator(".search-modal .tl-info").textContent()).toMatch(/encrypted rooms: searched on this device/);
  });
});
