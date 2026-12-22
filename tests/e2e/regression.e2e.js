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

describe("editing a message several times", () => {
  const last = () => s.page.locator("#timeline .msg[data-id]").last();
  /** Sends `text` and returns the final ID of that message (waits for it to be shown, then confirmed by the server). */
  const sendAndGetId = async (text) => {
    await s.page.fill(composer, text);
    await s.page.keyboard.press("Enter");
    const mine = () => s.page.locator("#timeline .msg[data-id]").filter({ has: s.page.locator(".m-body", { hasText: text }) }).last();
    await expect.poll(() => mine().getAttribute("data-id").catch(() => null), { timeout: 15000 }).toMatch(/^\$/);
    return mine().getAttribute("data-id");
  };
  const edit = async (text) => {
    await s.page.keyboard.press("ArrowUp");                                   // edit my last message
    await expect.poll(() => s.page.inputValue(composer)).not.toBe("");
    await s.page.fill(composer, text);
    await s.page.keyboard.press("Enter");
  };
  it("editing: ↑ / ↓ move to my previous / next message while the text is unchanged; ↓ after the last one stops editing", async () => {
    await s.page.keyboard.press("Escape");
    await sendAndGetId("my older message");
    await sendAndGetId("my newer message");
    await s.page.keyboard.press("ArrowUp");
    await expect.poll(() => s.page.inputValue(composer)).toBe("my newer message");
    await s.page.keyboard.press("ArrowUp");
    await expect.poll(() => s.page.inputValue(composer)).toBe("my older message");
    await s.page.keyboard.press("ArrowDown");
    await expect.poll(() => s.page.inputValue(composer)).toBe("my newer message");
    await s.page.keyboard.press("ArrowDown");
    await expect.poll(() => s.page.inputValue(composer)).toBe("");                  // editing stopped
    expect(await s.page.isVisible("#composer-area .c-edit")).toBe(false);
  });
  it("the 2nd edit (↑ again) edits the original message, not the previous edit: the message was shown empty", async () => {
    await s.page.keyboard.press("Escape");
    const id = await sendAndGetId("edit me");
    for (const text of ["edit me twice", "edit me three times"]) {
      await edit(text);
      await expect.poll(() => s.page.locator(`#timeline .msg[data-id="${id}"] .m-body`).textContent(), { timeout: 15000 }).toContain(text);
    }
    await s.page.keyboard.press("ArrowUp");
    await expect.poll(() => s.page.inputValue(composer)).toBe("edit me three times");   // never the "* …" text of an edit
    await s.page.keyboard.press("Escape");
  });
  it("editing a message and sending it empty asks to delete it: cancel = still editing, confirm = deleted for everyone", async () => {
    const id = await sendAndGetId("delete me by emptying");
    await s.page.keyboard.press("ArrowUp");
    await expect.poll(() => s.page.inputValue(composer)).toBe("delete me by emptying");
    await s.page.fill(composer, "");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator(".modal header").textContent()).toContain("Delete the message");
    expect(await s.page.textContent(".modal")).toContain("This message will be deleted for all participants. This cannot be undone.");
    await s.page.click(".modal footer .btn.secondary");                        // Cancel
    await s.page.waitForSelector(".modal", { state: "detached" });
    expect(await s.page.isVisible("#composer-area .c-edit")).toBe(true);       // still editing
    await s.page.keyboard.press("Enter");
    await s.page.click(".modal .btn.danger");                                  // Delete
    await expect.poll(() => s.page.locator(`#timeline .msg[data-id="${id}"] .m-body`).textContent(), { timeout: 15000 }).toContain("This message was deleted");
    expect(await s.page.isVisible("#composer-area .c-edit")).toBe(false);      // editing closed
  });
  it("editing a message with a mention keeps the mention (pill and m.mentions)", async () => {
    const bob = fx().users.bob;
    // the message with its mention is sent through the API (the suggestion list has its own tests): what is
    // tested here is the edit made in pticha
    const tag = "please-" + fx().run.slice(-5);
    await sendAs(fx().users.alice, fx().rooms.general, { msgtype: "m.text", body: `Ping @${bob.name} ${tag}`, format: "org.matrix.custom.html",
      formatted_body: `Ping <a href="https://matrix.to/#/${bob.userId}">@${bob.name}</a> ${tag}`, "m.mentions": { user_ids: [bob.userId] } });
    const ping = () => s.page.locator("#timeline .msg[data-id]").filter({ has: s.page.locator(".m-body", { hasText: tag }) }).last();
    await expect.poll(() => ping().locator("a.pill").getAttribute("data-mx").catch(() => null), { timeout: 20000 }).toBe(bob.userId);
    await expect.poll(() => ping().getAttribute("data-id"), { timeout: 15000 }).toMatch(/^\$/);
    await s.page.fill(composer, "");
    const id = await ping().getAttribute("data-id");
    await s.page.keyboard.press("ArrowUp");
    await expect.poll(() => s.page.inputValue(composer)).toContain(tag);
    await s.page.fill(composer, (await s.page.inputValue(composer)).replace(tag, tag + ", edited"));
    await s.page.keyboard.press("Enter");
    const msg = s.page.locator(`#timeline .msg[data-id="${id}"]`);
    await expect.poll(() => msg.locator(".m-body").textContent(), { timeout: 15000 }).toContain(tag + ", edited");
    expect(await msg.locator("a.pill").getAttribute("data-mx")).toBe(bob.userId);
    // on the server: the edit still mentions bob (link and m.mentions)
    const serverEdit = async () => (await (await fetch(`${fx().hs}/_matrix/client/v1/rooms/${encodeURIComponent(fx().rooms.general)}/relations/${encodeURIComponent(id)}/m.replace`,
      { headers: { Authorization: "Bearer " + fx().users.alice.token } })).json()).chunk.find((e) => e.content["m.new_content"]?.body.includes(tag + ", edited"));
    await expect.poll(serverEdit, { timeout: 15000 }).toBeTruthy();
    const edited = (await serverEdit()).content["m.new_content"];
    expect(edited["m.mentions"].user_ids).toEqual([bob.userId]);
    expect(edited.formatted_body).toContain(`https://matrix.to/#/${bob.userId}`);
  });
});

describe("@room: rights and diagnostic", () => {
  it("member without the right: \"Why?\" explains the levels and who can change them", async () => {
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.fill(composer, "@room meeting in 5 minutes");
    await s.page.locator("#composer-area .composer-hint >> text=Why?").click();
    const table = s.page.locator(".modal .diag");
    await table.waitFor();
    const text = await table.textContent();
    expect(text).toContain(fx().users.alice.userId);
    expect(text).toMatch(/Your level\s*0/);
    expect(text).toMatch(/Level needed for @room\s*50 — Matrix default/);
    expect(text).toContain(fx().users.bob.userId);                     // who can change it: the room's creator
    expect(await s.page.locator(".modal footer >> text=Allow everyone").count()).toBe(0);
    await s.page.click('.modal footer button:has-text("Close")');
    await s.page.fill(composer, "");
  });
  it("creator of a version 12 room: @room allowed even with a required level of 100", async () => {
    const name = `v12-${fx().run}`;
    const r = await fetch(`${fx().hs}/_matrix/client/v3/createRoom`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + fx().users.alice.token },
      body: JSON.stringify({ name, preset: "private_chat", power_level_content_override: { notifications: { room: 100 } } }) });
    const roomId = (await r.json()).room_id;
    const create = await (await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.create/`, { headers: { Authorization: "Bearer " + fx().users.alice.token } })).json();
    await roomItem(s.page, name).click({ timeout: 20000 });
    await s.page.fill(composer, "@room hello");
    await s.page.waitForTimeout(300);
    const hint = await s.page.textContent("#composer-area .composer-hint");
    if (+create.room_version >= 12) expect(hint).not.toContain("not allowed");                    // creators have no limit
    await s.page.click("#tb-more");
    await s.page.click("#ctxmenu >> text=Who can notify the whole room…");
    const text = await s.page.locator(".modal .diag").textContent();
    expect(text).toMatch(/Level needed for @room\s*100 — set in the room/);
    if (+create.room_version >= 12) expect(text).toContain("unlimited (room creator)");
    await s.page.click('.modal footer button:has-text("Close")');
    await s.page.fill(composer, "");
  });
});

describe("search in every room", () => {
  it("finds an image by its file name, and never lists a room topic as an empty message", async () => {
    const { bob } = fx().users, word = "zz" + fx().run.slice(-6);
    const room = fx().rooms.general;
    await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(room)}/state/m.room.topic`, { method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + bob.token }, body: JSON.stringify({ topic: `Topic ${word}` }) });
    await sendAs(bob, room, { msgtype: "m.image", body: `${word}-photo.png`, url: "mxc://localhost/none", info: { mimetype: "image/png", w: 10, h: 10 } });
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.keyboard.press("Control+Shift+F");
    const box = s.page.locator("#contextbar input[type=search]");
    await box.fill(word);
    const hits = s.page.locator("#contextbar .search-hit");
    await expect.poll(() => hits.count(), { timeout: 20000 }).toBe(1);
    expect(await hits.first().locator(".m-body").textContent()).toBe(`Image: ${word}-photo.png`);
    expect(await hits.first().locator("mark").textContent()).toBe(word);
    await s.page.click("#cb-close");
  });
});

describe("images sent by other clients", () => {
  // 1×1 GIF uploaded to the test server
  // (unique bytes: Synapse quarantines on upload a file identical to one already quarantined)
  const GIF = Buffer.concat([Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64"), Buffer.from(String(Math.random()))]);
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
    const aliceReaction = async () => (await (await fetch(`${fx().hs}/_matrix/client/v1/rooms/${encodeURIComponent(fx().rooms.general)}/relations/${encodeURIComponent(target)}/m.annotation`,
      { headers: { Authorization: "Bearer " + fx().users.alice.token } })).json()).chunk.find((e) => e.sender === fx().users.alice.userId);
    await expect.poll(aliceReaction, { timeout: 15000 }).toBeTruthy();
    const mine = await aliceReaction();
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

describe("text rendering", () => {
  it("a space is a normal space (Linux with the Noto Color Emoji font: it gave its very wide space to the text)", async () => {
    const width = await s.page.evaluate(() => {
      const body = document.querySelector("#timeline .m-body") || document.body;
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = getComputedStyle(body).font;
      return { space: ctx.measureText("a b").width - ctx.measureText("ab").width, size: parseFloat(getComputedStyle(body).fontSize) };
    });
    expect(width.space).toBeGreaterThan(0);
    expect(width.space).toBeLessThan(width.size * 0.45);              // a normal space is about a quarter to a third of the size
  });
  it("emojis: bundled colour font (same emojis on every system), loaded and used; system emoji fonts only as a fallback", async () => {
    const font = await s.page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font).toMatch(/^"?pticha Emoji"?,.*sans-serif.*Noto Color Emoji/);
    await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: "emoji font check 😀🎉" });
    await expect.poll(() => s.page.locator("#timeline .m-body").last().textContent(), { timeout: 15000 }).toContain("emoji font check");
    await expect.poll(() => s.page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.replace(/"/g, "") === "pticha Emoji" && f.status === "loaded"); }), { timeout: 15000 }).toBe(true);
    const head = await s.page.evaluate(async () => Array.from(new Uint8Array(await (await fetch("fonts/twemoji.woff2")).arrayBuffer()).slice(0, 4)));
    expect(String.fromCharCode(...head)).toBe("wOF2");                // served with the interface (format checked by a unit test)
  });
});

describe("stability", () => {
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
