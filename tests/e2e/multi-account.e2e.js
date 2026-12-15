// End-to-end multiple accounts: merged list, filters and counters, shared room, identity, sign-out
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, sendAs } from "./helpers.js";

let s;
beforeAll(async () => {
  // unread mention of carol of its own (the scheduling tests open carol's "club" room, which reads the setup mention)
  const carol = fx().users.carol;
  await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: `${carol.name} for the multi-account test`, "m.mentions": { user_ids: [carol.userId] },
    format: "org.matrix.custom.html", formatted_body: `<a href="https://matrix.to/#/${carol.userId}">${carol.name}</a> for the multi-account test` });
  s = await launch();
  await login(s.page, fx().users.alice);
  // Adding the second account (carol)
  await s.page.click("#nb-me");
  await s.page.click("#ctxmenu >> text=Add an account");
  await login(s.page, fx().users.carol);
  await s.page.waitForSelector("#acc-filter:not(.hidden)", { timeout: 30000 });
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("merged list", () => {
  it("\"All\" filter + one per account, with the mention in red for carol", async () => {
    const chips = s.page.locator("#acc-filter .acc-chip");
    expect(await chips.count()).toBe(3);
    await expect.poll(() => s.page.locator("#acc-filter .acc-count.hl").count(), { timeout: 20000 }).toBeGreaterThan(0);
  });
  it("the shared room appears only once, with a two-colour stripe", async () => {
    // (the list updates during the second account's 1st sync: wait until it is stable)
    const item = roomItem(s.page, `team-${fx().run}`);
    const bar = async () => (await item.count()) === 1 ? item.locator(".acc-bar").evaluate((n) => n.style.background) : "";
    await expect.poll(bar, { timeout: 20000 }).toMatch(/linear-gradient/);
    expect(await item.count()).toBe(1);
    expect(((await bar()).match(/rgb\(/g) || []).length).toBeGreaterThanOrEqual(4);   // two colours
  });
  it("account filter: only that account's rooms", async () => {
    await s.page.locator("#acc-filter .acc-chip").nth(1).click();
    const names = await s.page.locator("#room-list .sb-name").allTextContents();
    expect(names).not.toContain(`club-${fx().run}`);        // carol's room only
    await s.page.locator("#acc-filter .acc-chip").nth(0).click();
    expect(await s.page.locator("#room-list .sb-name").allTextContents()).toContain(`club-${fx().run}`);
  });
});

describe("identity in a shared room", () => {
  it("the composer shows the account and lets you switch", async () => {
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.waitForSelector(".id-chip");
    const before = await s.page.textContent(".id-chip");
    await s.page.click(".id-chip");
    const target = before.includes(fx().users.alice.userId) ? fx().users.carol.userId : fx().users.alice.userId;
    await s.page.click(`#ctxmenu button:has-text("${target}")`);
    await expect.poll(() => s.page.textContent(".id-chip"), { timeout: 15000 }).toContain(target);
    await s.page.fill("#composer-area textarea", "Message from the second account");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator("#timeline .msg[data-id]").last().getAttribute("data-id"), { timeout: 15000 }).toMatch(/^\$/);
  });
});

describe("signing out a single account", () => {
  it("the other account stays signed in, the filters disappear", async () => {
    await s.page.click("#nb-me");
    await s.page.click(`#ctxmenu button:has-text("${fx().users.carol.userId}")`);
    await s.page.click(".modal .btn.secondary-danger");
    await s.page.click(".modal-bg:last-child .btn.danger");
    await expect.poll(() => s.page.isVisible("#acc-filter"), { timeout: 20000 }).toBe(false);
    expect(await s.page.textContent("#home-server")).toContain(fx().users.alice.userId);
  });
});
