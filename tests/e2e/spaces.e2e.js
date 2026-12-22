// Spaces: bar on the left of the list, list filtered to the rooms of a space (sub-spaces included),
// unread badge, browsing the space and joining one of its rooms, keyboard
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, sendAs, axeViolations } from "./helpers.js";

const q = encodeURIComponent;
async function api(user, method, path, body) {
  const r = await fetch(fx().hs + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + user.token }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${await r.text()}`);
  return r.json();
}
const create = (user, body) => api(user, "POST", "/_matrix/client/v3/createRoom", { preset: "private_chat", ...body }).then((r) => r.room_id);
const addChild = (user, space, child, order) => api(user, "PUT", `/_matrix/client/v3/rooms/${q(space)}/state/m.space.child/${q(child)}`, { via: ["localhost"], ...(order ? { order } : {}) });
const join = (user, roomId) => api(user, "POST", `/_matrix/client/v3/join/${q(roomId)}`, {});

let s, ids;
beforeAll(async () => {
  const { bob, gina } = fx().users, run = fx().run;
  const space = await create(bob, { name: `Company ${run}`, creation_content: { type: "m.space" }, invite: [gina.userId] });
  const sub = await create(bob, { name: `Engineering ${run}`, creation_content: { type: "m.space" }, invite: [gina.userId] });
  const deep = await create(bob, { name: `Platform ${run}`, creation_content: { type: "m.space" }, invite: [gina.userId] });
  const announce = await create(bob, { name: `announce-${run}`, invite: [gina.userId] });
  const eng = await create(bob, { name: `eng-${run}`, invite: [gina.userId] });
  const open = await create(bob, { name: `open-${run}`, preset: "public_chat" });             // not joined by gina: to join from the space
  const outside = await create(bob, { name: `outside-${run}`, invite: [gina.userId] });
  await addChild(bob, space, announce, "a");
  await addChild(bob, space, sub, "b");
  await addChild(bob, space, open, "c");
  await addChild(bob, sub, eng);
  await addChild(bob, sub, deep);
  await addChild(bob, deep, sub);                                                             // cycle below the top space: must not loop
  for (const r of [space, sub, deep, announce, eng, outside]) await join(gina, r);
  ids = { space, sub, announce, eng, open, outside };
  s = await launch();
  await login(s.page, gina);
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

const listText = () => s.page.textContent("#room-list");
const spaceBtn = (name) => s.page.locator(`#space-bar .space-btn[title^="${name}"]`);

describe("spaces", () => {
  it("the bar shows Home and the top space only (the sub-space is inside it)", async () => {
    await s.page.waitForSelector("#space-bar:not(.hidden)", { timeout: 30000 });
    await expect.poll(() => s.page.locator("#space-bar .space-btn").count(), { timeout: 20000 }).toBe(2);
    expect(await spaceBtn(`Company ${fx().run}`).count()).toBe(1);
    expect(await spaceBtn(`Engineering ${fx().run}`).count()).toBe(0);
    expect(await listText()).toContain(`outside-${fx().run}`);                                 // Home: everything
  });
  it("a space shows its rooms and those of its sub-spaces, nothing else", async () => {
    await spaceBtn(`Company ${fx().run}`).click();
    await expect.poll(listText, { timeout: 15000 }).toContain(`eng-${fx().run}`);
    const text = await listText();
    expect(text).toContain(`announce-${fx().run}`);
    expect(text).not.toContain(`outside-${fx().run}`);
    expect(text).toContain(`Company ${fx().run}`);                                               // header of the space
    expect(await spaceBtn(`Company ${fx().run}`).getAttribute("aria-pressed")).toBe("true");
    expect(await axeViolations(s.page)).toEqual([]);                                             // bar of spaces, space header
  });
  it("a message in a room of a sub-space shows an unread badge on the space", async () => {
    await s.page.locator("#space-bar .space-btn").first().click();                              // Home
    await sendAs(fx().users.bob, ids.eng, { msgtype: "m.text", body: "space badge" });
    await expect.poll(() => spaceBtn(`Company ${fx().run}`).locator(".badge").textContent().catch(() => ""), { timeout: 20000 }).toBe("1");
  });
  it("Ctrl+Alt+↓ goes to the next space, Ctrl+Alt+↑ back to Home", async () => {
    await s.page.keyboard.press("Control+Alt+ArrowDown");
    await expect.poll(() => spaceBtn(`Company ${fx().run}`).getAttribute("aria-pressed")).toBe("true");
    await s.page.keyboard.press("Control+Alt+ArrowUp");
    await expect.poll(() => s.page.locator("#space-bar .space-btn").first().getAttribute("aria-pressed")).toBe("true");
  });
  it("browsing the space lists its rooms; joining one opens it and keeps the space filter", async () => {
    await spaceBtn(`Company ${fx().run}`).click({ button: "right" });
    await s.page.click("#ctxmenu >> text=Browse the space");
    const row = s.page.locator(".space-browse .dir-row", { hasText: `open-${fx().run}` });
    await row.waitFor({ timeout: 20000 });
    expect(await s.page.locator(".space-browse .dir-row", { hasText: `Engineering ${fx().run}` }).textContent()).toContain("Space: ");
    expect(await axeViolations(s.page)).toEqual([]);
    await row.locator("button", { hasText: "Join" }).click();
    await expect.poll(() => s.page.textContent("#rh-name").catch(() => ""), { timeout: 20000 }).toContain(`open-${fx().run}`);
    const r = await fetch(`${fx().hs}/_matrix/client/v3/joined_rooms`, { headers: { Authorization: "Bearer " + fx().users.gina.token } });
    expect((await r.json()).joined_rooms).toContain(ids.open);
  });
  it("create a space: it appears selected in the bar; existing rooms can be added to it", async () => {
    const name = `Projects ${fx().run}`;
    await s.page.click("#nb-create");
    await s.page.click("#ctxmenu >> text=Space");
    await s.page.fill('.modal input[aria-label="Name"]', name);
    await s.page.click(".modal footer >> text=Create");
    await expect.poll(() => spaceBtn(name).getAttribute("aria-pressed").catch(() => null), { timeout: 20000 }).toBe("true");
    await spaceBtn(name).click({ button: "right" });
    await s.page.click("#ctxmenu >> text=Add existing rooms…");
    await s.page.locator(".space-add-row", { hasText: `outside-${fx().run}` }).locator("input").check();
    await s.page.click(".modal footer >> text=Add");
    await expect.poll(listText, { timeout: 20000 }).toContain(`outside-${fx().run}`);
  });
  it("a room created while the space is selected goes into it; \"Remove from the space\" takes it out", async () => {
    const room = `inside-${fx().run}`;
    await s.page.click("#nb-create");
    await s.page.click('#ctxmenu >> text="Room"');
    await s.page.fill(".modal input[placeholder='room-name']", room);
    await s.page.click(".modal footer .btn.primary");
    await expect.poll(() => s.page.textContent("#rh-name").catch(() => ""), { timeout: 20000 }).toContain(room);
    await expect.poll(listText, { timeout: 20000 }).toContain(room);
    await roomItem(s.page, `outside-${fx().run}`).click({ button: "right" });
    await s.page.click("#ctxmenu >> text=/Remove from the space/");
    await expect.poll(listText, { timeout: 20000 }).not.toContain(`outside-${fx().run}`);
    expect(await listText()).toContain(room);
  });
  it("the spaces bar can be hidden (Display menu): every conversation is then shown", async () => {
    await spaceBtn(`Company ${fx().run}`).click();
    await expect.poll(listText).not.toContain(`outside-${fx().run}`);
    await s.page.click("#nb-display");
    await s.page.click("#ctxmenu >> text=Spaces bar");
    await expect.poll(() => s.page.locator("#space-bar.hidden").count()).toBe(1);
    await expect.poll(listText).toContain(`outside-${fx().run}`);
    await s.page.click("#nb-display");
    await s.page.click("#ctxmenu >> text=Spaces bar");
    await expect.poll(() => s.page.locator("#space-bar:not(.hidden)").count()).toBe(1);
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
