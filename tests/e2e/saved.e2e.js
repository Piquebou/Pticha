// Saved messages: "Save for later" in a message's menu, list in the avatar menu, opening and removing
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, sendAs, accountData, axeViolations } from "./helpers.js";

let s;
const tag = () => "save-me-" + fx().run.slice(-5);
beforeAll(async () => {
  s = await launch();
  await login(s.page, fx().users.carol);
  await sendAs(fx().users.bob, fx().rooms.club, { msgtype: "m.text", body: tag() + " to read later" });
  await roomItem(s.page, `club-${fx().run}`).click();
  await s.page.locator("#timeline .m-body", { hasText: tag() }).waitFor({ timeout: 20000 });
});
afterAll(async () => { await s?.close(); s?.cleanup(); });
const msg = () => s.page.locator("#timeline .msg[data-id]").filter({ has: s.page.locator(".m-body", { hasText: tag() }) }).last();
const saved = async () => (await accountData(fx().users.carol, "io.github.piquebou.pticha.saved"))?.items || [];

describe("saved messages", () => {
  it("\"Save for later\" keeps the message in the profile", async () => {
    await msg().hover();
    await msg().locator('.m-toolbar button[title="More options"]').click();
    await s.page.click("#ctxmenu >> text=Save for later");
    await expect.poll(async () => (await saved()).map((i) => i.eventId), { timeout: 15000 }).toEqual([await msg().getAttribute("data-id")]);
  });
  it("the list (avatar menu) shows it; a click opens the message", async () => {
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Saved messages (1)");
    const row = s.page.locator(".saved-list .saved-hit", { hasText: tag() });
    await row.waitFor({ timeout: 15000 });
    expect(await row.textContent()).toContain(`club-${fx().run}`);
    expect(await axeViolations(s.page)).toEqual([]);
    await row.click();
    await expect.poll(() => s.page.textContent("#rh-name")).toContain(`club-${fx().run}`);
    await expect.poll(() => msg().getAttribute("class")).toContain("highlight");
  });
  it("removing it from the list empties the profile", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Saved messages (1)");
    await s.page.click('.saved-list button[title="Remove from saved messages"]');
    await expect.poll(saved, { timeout: 15000 }).toEqual([]);
    await s.page.locator(".saved-list .empty").waitFor();
    await s.page.click('.modal footer button:has-text("Close")');
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
