// End-to-end regression tests: fixed bugs that only show in the real application
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, sendAs } from "./helpers.js";

let s;
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.alice); });
afterAll(async () => { await s?.close(); s?.cleanup(); });
const composer = "#composer-area textarea";

describe("conversation list", () => {
  it("\"nullnull\" shown after the room name in Medium / Condensed view", async () => {
    for (const mode of ["Medium", "Condensed", "Extended"]) {
      await s.page.click("#nb-display");
      await s.page.click(`#ctxmenu >> text=${mode}`);
      expect(await s.page.textContent("#room-list"), mode).not.toMatch(/null|undefined/);
    }
  });
  it("\"Mark as unread\" shows the badge", async () => {
    const item = roomItem(s.page, `team-${fx().run}`);
    await item.click({ button: "right" });
    const mark = s.page.locator("#ctxmenu >> text=Mark as unread");
    if (await mark.count()) {
      await mark.click();
      await expect.poll(() => item.locator(".badge.dot, .badge").count(), { timeout: 15000 }).toBeGreaterThan(0);
    } else {
      await s.page.keyboard.press("Escape");
    }
  });
});

describe("typing", () => {
  beforeAll(async () => { await roomItem(s.page, `team-${fx().run}`).click(); await s.page.waitForSelector(composer); });

  it("\"Here is the list:\" + Enter sends the message (no emoji inserted)", async () => {
    await s.page.fill(composer, "");
    await s.page.type(composer, "Here is the list :");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator("#timeline .m-body").last().textContent(), { timeout: 15000 }).toBe("Here is the list :");
    expect(await s.page.inputValue(composer)).toBe("");
  });
  it("emoji list as soon as \":\" is typed, chosen with Enter after a letter", async () => {
    await s.page.type(composer, "Super :ro");
    await s.page.waitForSelector("#popover:not(.hidden)");
    expect(await s.page.textContent("#popover")).toContain("🤣");
    await s.page.keyboard.press("Enter");
    expect(await s.page.inputValue(composer)).toBe("Super 🤣 ");
    await s.page.fill(composer, "");
  });
  it("no emoji list inside a time (12:30)", async () => {
    await s.page.type(composer, "Meeting at 12:30");
    await s.page.waitForTimeout(300);
    expect(await s.page.isVisible("#popover")).toBe(false);
    await s.page.fill(composer, "");
  });
  it("Enter inside a code block sends the message straight away (Shift+Enter for a new line)", async () => {
    await s.page.fill(composer, "");
    await s.page.type(composer, "```js");
    await s.page.keyboard.press("Shift+Enter");
    await s.page.type(composer, "const sendNow = 42;");
    await s.page.keyboard.press("Enter");
    expect(await s.page.inputValue(composer)).toBe("");
    await expect.poll(() => s.page.locator("#timeline pre code").last().textContent(), { timeout: 15000 }).toContain("const sendNow = 42;");
  });
});

describe("editing a message", () => {
  it("turning an existing message into a code block (``` around the text): the content is kept", async () => {
    await s.page.keyboard.press("Escape");
    await s.page.fill(composer, "const answer = 42;");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator("#timeline .m-body").allTextContents(), { timeout: 15000 }).toContain("const answer = 42;");
    await s.page.keyboard.press("ArrowUp");                                 // edit my last message
    await expect.poll(() => s.page.inputValue(composer)).toBe("const answer = 42;");
    await s.page.fill(composer, "```const answer = 42;```");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator("#timeline pre code").allTextContents(), { timeout: 15000 }).toContain("const answer = 42;");
    expect(await s.page.locator("#timeline .m-body").allTextContents()).not.toContain("const answer = 42;");   // replaced, not duplicated
  });
});

describe("images sent by other clients", () => {
  // 1×1 GIF uploaded to the test server
  const GIF = Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
  let mxc;
  beforeAll(async () => {
    const r = await fetch(`${fx().hs}/_matrix/media/v3/upload?filename=a.gif`, { method: "POST", body: GIF,
      headers: { Authorization: "Bearer " + fx().users.bob.token, "Content-Type": "image/gif" } });
    mxc = (await r.json()).content_uri;
  });
  const shown = () => s.page.evaluate((u) => [...document.querySelectorAll("#timeline img")].filter((i) => i.dataset.mxc === u && i.src.startsWith("blob:")).length, mxc);

  it("a GIF inside an HTML message is loaded, and its address is never shown as text", async () => {
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: mxc, format: "org.matrix.custom.html", formatted_body: `<img src="${mxc}" alt="${mxc}" height="120">` });
    await expect.poll(shown, { timeout: 15000 }).toBe(1);
    expect(await s.page.locator("#timeline .m-body").last().textContent()).not.toContain("mxc://");
  });
  it("a text message holding only a Matrix address is shown as an image", async () => {
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: mxc });
    await expect.poll(shown, { timeout: 15000 }).toBe(2);
  });
  it("custom emoji reaction (key = image address): image and short name, never the address; joining keeps the short name", async () => {
    const target = await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: "react to me" });
    const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/send/m.reaction/r${Date.now()}`, { method: "PUT",
      headers: { Authorization: "Bearer " + fx().users.bob.token, "Content-Type": "application/json" },
      body: JSON.stringify({ "m.relates_to": { rel_type: "m.annotation", event_id: target, key: mxc }, "com.beeper.reaction.shortcode": ":party:" }) });
    expect(r.ok).toBe(true);
    const chip = s.page.locator(`#timeline .msg[data-id="${target}"] .reaction:not(.add)`);
    await expect.poll(() => chip.locator("img.inline-emote").evaluate((i) => i.src.startsWith("blob:")).catch(() => false), { timeout: 15000 }).toBe(true);
    expect(await chip.textContent()).not.toContain("mxc://");
    expect(await chip.getAttribute("title")).toContain(":party:");
    await chip.click();
    await expect.poll(() => chip.textContent(), { timeout: 15000 }).toContain("2");
    const { chunk } = await (await fetch(`${fx().hs}/_matrix/client/v1/rooms/${encodeURIComponent(fx().rooms.general)}/relations/${encodeURIComponent(target)}/m.annotation`,
      { headers: { Authorization: "Bearer " + fx().users.alice.token } })).json();
    const mine = chunk.find((e) => e.sender === fx().users.alice.userId);
    expect(mine.content["m.relates_to"].key).toBe(mxc);
    expect(mine.content["com.beeper.reaction.shortcode"]).toBe(":party:");
  });
  it("an image whose caption is its address: no address shown", async () => {
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.image", body: mxc, url: mxc, info: { mimetype: "image/gif", w: 1, h: 1 } });
    await expect.poll(() => s.page.locator("#timeline .msg").last().locator(".m-attach img").count(), { timeout: 15000 }).toBe(1);
    expect(await s.page.locator("#timeline .msg").last().textContent()).not.toContain("mxc://");
  });
});

describe("right-click menu", () => {
  const recordMenus = () => s.app.evaluate(({ Menu }) => {
    globalThis.__menus = [];
    Menu.prototype.popup = function () { globalThis.__menus.push(this.items.map((i) => i.label)); };
  });
  const menus = () => s.app.evaluate(() => globalThis.__menus);
  /** Selects the text of `loc`, right-clicks it and returns the native menu shown (retried: the timeline may re-render). */
  const rightClickSelection = async (loc, position) => {
    await s.app.evaluate(() => { globalThis.__menus = []; });
    await loc.evaluate((n) => { const r = document.createRange(); r.selectNodeContents(n); getSelection().removeAllRanges(); getSelection().addRange(r); });
    await loc.click({ button: "right", ...(position ? { position } : {}) });
    await s.page.waitForTimeout(300);
    return (await menus())[0] || [];
  };

  it("selected message text: \"Copy\"", async () => {
    await recordMenus();
    const body = s.page.locator("#timeline .m-body").filter({ hasText: "Here is the list :" }).first();
    await expect.poll(() => rightClickSelection(body), { timeout: 15000 }).toEqual(["Copy"]);
  });
  it("selected text in a code block: \"Copy\"", async () => {
    await recordMenus();
    const code = s.page.locator("#timeline pre code").filter({ hasText: "const answer = 42;" }).last();
    await expect.poll(() => rightClickSelection(code, { x: 10, y: 8 }), { timeout: 15000 }).toEqual(["Copy"]);
  });
  it("composer: cut / copy / paste / select all", async () => {
    await recordMenus();
    await s.page.locator(composer).click({ button: "right" });
    await expect.poll(async () => (await menus())[0] || [], { timeout: 10000 }).toEqual(expect.arrayContaining(["Cut", "Copy", "Paste", "Select all"]));
  });
  it("the room list keeps its own menu (no native menu on top)", async () => {
    await recordMenus();
    await roomItem(s.page, `team-${fx().run}`).click({ button: "right" });
    await s.page.waitForSelector("#ctxmenu:not(.hidden)");
    await s.page.keyboard.press("Escape");
    expect(await menus()).toEqual([]);
  });
});

describe("stability", () => {
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
