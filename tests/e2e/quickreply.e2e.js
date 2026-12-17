// Notifications with quick reply (Windows / Linux option): pticha's own notification window
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, sendAs } from "./helpers.js";

let s;
// dave's room-002 (shared with bob, not encrypted): other test files do not count on its unread state
const roomId = () => fx().rooms.many[2];
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.dave); });
afterAll(async () => { await s?.close(); s?.cleanup(); });

const popupPage = async () => {
  for (let i = 0; i < 100; i++) {
    const p = s.app.windows().find((w) => w.url().endsWith("/notify.html"));
    if (p) return p;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("no quick-reply window");
};
const lastBodies = async () => {
  const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(roomId())}/messages?dir=b&limit=10`, { headers: { Authorization: "Bearer " + fx().users.bob.token } });
  return (await r.json()).chunk.filter((e) => e.type === "m.room.message").map((e) => `${e.sender}|${e.content.body}`);
};

describe("notifications with quick reply", () => {
  it("off by default; turned on in the preferences", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Preferences");
    const cb = s.page.locator("label.toggle-row", { hasText: "Notifications with quick reply" }).locator("input");
    expect(await cb.isChecked()).toBe(false);
    await cb.check();
    await s.page.click(".modal .btn.primary");
    await s.page.click("#nb-home");                                            // the room is not open: it notifies
  });

  it("a message shows pticha's window (sender, text); the reply typed there is sent to the room", async () => {
    await sendAs(fx().users.bob, roomId(), { msgtype: "m.text", body: "Lunch at noon?" });
    const p = await popupPage();
    const card = p.locator(".card", { hasText: "Lunch at noon?" });
    await card.waitFor({ timeout: 20000 });
    expect(await card.locator(".title").textContent()).toContain(fx().users.bob.name);
    await card.locator("input").fill("Yes, *see you* there");
    await card.locator("input").press("Enter");
    await expect.poll(lastBodies, { timeout: 15000 }).toContain(`${fx().users.dave.userId}|Yes, *see you* there`);
    await expect.poll(() => card.textContent()).toContain("✓ Yes, *see you* there");
  });

  it("\"Mark as read\": the room's unread badge goes away", async () => {
    await sendAs(fx().users.bob, roomId(), { msgtype: "m.text", body: "Another one" });
    const item = s.page.locator(`#room-list .sb-item[data-room="${roomId()}"]`);
    await expect.poll(() => item.locator(".badge").count(), { timeout: 20000 }).toBeGreaterThan(0);
    const p = await popupPage();
    const card = p.locator(".card", { hasText: "Another one" });
    await card.waitFor({ timeout: 20000 });
    await card.locator("button", { hasText: "Mark as read" }).click();
    await expect.poll(() => item.locator(".badge").count(), { timeout: 15000 }).toBe(0);
  });

  it("the window is isolated: no access to the main window's functions, texts never interpreted as HTML", async () => {
    const p = await popupPage();
    expect(await p.evaluate(() => typeof window.desktop)).toBe("undefined");
    expect(await p.evaluate(() => Object.keys(window.notify).sort())).toEqual(["onAdd", "open", "read", "reply", "size"]);
    await sendAs(fx().users.bob, roomId(), { msgtype: "m.text", body: '<img src=x onerror="window.__pwn=1"><b>bold</b>' });
    const card = p.locator(".card", { hasText: "<b>bold</b>" });
    await card.waitFor({ timeout: 20000 });
    expect(await card.locator("img, b").count()).toBe(0);
    expect(await p.evaluate(() => window.__pwn)).toBeUndefined();
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
