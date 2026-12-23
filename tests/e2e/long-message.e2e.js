// Message too long for Matrix: pticha offers to send it as a text file (.txt), which can then be read in pticha
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem } from "./helpers.js";

const composer = "#composer-area textarea";
let s, roomId;
const api = async (method, path, token, body) => {
  const r = await fetch(fx().hs + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
// 70,000 characters on several lines, with non-ASCII characters: more than the 65,536 bytes of a Matrix event
const LONG = Array.from({ length: 1000 }, (_, i) => `line ${String(i).padStart(4, "0")} \u00b5\u03a9 ` + "x".repeat(55)).join("\n");

beforeAll(async () => {
  const frank = fx().users.frank;
  roomId = (await api("POST", "/_matrix/client/v3/createRoom", frank.token, { name: `long-${fx().run}`, preset: "private_chat" })).room_id;
  s = await launch();
  await login(s.page, frank);
  await roomItem(s.page, `long-${fx().run}`).click();
  await s.page.waitForSelector(composer);
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

async function lastEvents() {
  const r = await api("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=10`, fx().users.frank.token);
  return r.chunk.filter((e) => e.type === "m.room.message");
}

describe("message too long", () => {
  it("a hint says it while typing", async () => {
    await s.page.fill(composer, LONG);
    await expect.poll(() => s.page.textContent("#composer-area .composer-hint")).toContain("text file (.txt)");
  });
  it("declining puts the text back in the field, nothing is sent", async () => {
    await s.page.press(composer, "Enter");
    await s.page.locator(".modal", { hasText: "Message too long" }).waitFor();
    await s.page.click(".modal footer >> text=Cancel");
    expect(await s.page.inputValue(composer)).toBe(LONG);
    expect((await lastEvents()).length).toBe(0);
  });
  it("accepting sends a .txt file with the exact text", async () => {
    await s.page.press(composer, "Enter");
    await s.page.click(".modal footer >> text=Send as a .txt file");
    await expect.poll(async () => (await lastEvents()).length, { timeout: 30000 }).toBe(1);
    const [ev] = await lastEvents();
    expect(ev.content.msgtype).toBe("m.file");
    expect(ev.content.body).toMatch(/^message-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/);
    expect(ev.content.info.mimetype).toBe("text/plain");
    const [server, mediaId] = ev.content.url.slice("mxc://".length).split("/");
    const r = await fetch(`${fx().hs}/_matrix/client/v1/media/download/${server}/${mediaId}`, { headers: { Authorization: "Bearer " + fx().users.frank.token } });
    expect(await r.text()).toBe(LONG);
    expect(await s.page.inputValue(composer)).toBe("");
  });
  it("the file is read in pticha as plain text", async () => {
    await s.page.locator("#timeline .txt-read").last().click();
    const view = s.page.locator(".modal .txt-view");
    await view.waitFor();
    expect(await view.textContent()).toBe(LONG);
    await s.page.click(".modal footer >> text=Close");
  });
  it("a normal message is still sent as a message", async () => {
    await s.page.fill(composer, "short one");
    await s.page.press(composer, "Enter");
    await expect.poll(async () => (await lastEvents())[0]?.content.body, { timeout: 15000 }).toBe("short one");
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
