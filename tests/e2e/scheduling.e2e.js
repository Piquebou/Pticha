// Scheduled messages and reminders (real due times of about one minute)
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem } from "./helpers.js";

const composer = "#composer-area textarea";
let s;
beforeAll(async () => {
  s = await launch();
  await login(s.page, fx().users.carol);
  await s.page.evaluate(() => {
    window.__notifs = [];
    window.Notification = class { constructor(title, o) { window.__notifs.push({ title, body: o?.body }); } };
  });
  await roomItem(s.page, `club-${fx().run}`).click();
  await s.page.waitForSelector(composer);
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

/** Due time "within the next minute" in the date-time field format. */
const nextMinute = () => {
  const d = new Date(Date.now() + 60e3);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const pickDate = async (value) => {
  await s.page.click("#ctxmenu >> text=Date and time…");
  await s.page.fill('.modal input[type="datetime-local"]', value);
  await s.page.click(".modal .btn.primary");
};
const bodies = () => s.page.locator("#timeline .m-body").allTextContents();

describe("scheduled messages", () => {
  it("scheduled: removed from the composer, stored encrypted", async () => {
    await s.page.fill(composer, "confidential scheduled message");
    await s.page.click("#composer-area .sched");
    await pickDate(nextMinute());
    await expect.poll(() => s.page.inputValue(composer)).toBe("");
    const stored = await s.page.evaluate(() => localStorage.getItem("pticha.scheduled"));
    expect(JSON.parse(stored)).toMatchObject({ v: 2 });
    expect(stored).not.toContain("confidential");
    expect(await bodies()).not.toContain("confidential scheduled message");
  });

  it("\"Remind me\" on a message, for the next minute", async () => {
    const msg = s.page.locator("#timeline .msg:not(.system)[data-id]").first();
    await msg.hover();
    await msg.locator('.m-toolbar button[title="Remind me"]').click();
    await pickDate(nextMinute());
    await s.page.click("#nb-me");
    await expect.poll(() => s.page.locator("#ctxmenu").textContent()).toMatch(/Scheduled messages and reminders \(2\)/);
    await s.page.keyboard.press("Escape");
  });

  it("on time: the message is sent by itself and the reminder shows", async () => {
    await expect.poll(bodies, { timeout: 150000, interval: 2000 }).toContain("confidential scheduled message");
    await expect.poll(() => s.page.evaluate(() => window.__notifs.map((n) => n.title)), { timeout: 60000, interval: 2000 }).toContainEqual(expect.stringMatching(/^Reminder/));
    expect(await s.page.evaluate(() => localStorage.getItem("pticha.scheduled"))).toBeNull();
  }, 240000);

  it("management list: send now a message planned for tomorrow", async () => {
    await s.page.fill(composer, "planned for tomorrow, sent now");
    await s.page.click("#composer-area .sched");
    await s.page.click("#ctxmenu >> text=/^Tomorrow at 9 am/");
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=/Scheduled messages and reminders/");
    await expect.poll(() => s.page.locator(".sched-item").count()).toBe(1);
    await s.page.click(".sched-item >> text=Send now");
    await expect.poll(bodies, { timeout: 15000 }).toContain("planned for tomorrow, sent now");
    await expect.poll(() => s.page.textContent(".sched-list")).toContain("No scheduled messages");
    await s.page.click(".modal .btn.primary");
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
