// Custom status with a time limit, and scheduled "do not disturb"
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx } from "./helpers.js";

let s;
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.carol); });
afterAll(async () => { await s?.close(); s?.cleanup(); });

const serverPresence = async () => {
  const r = await fetch(`${fx().hs}/_matrix/client/v3/presence/${encodeURIComponent(fx().users.carol.userId)}/status`,
    { headers: { Authorization: "Bearer " + fx().users.bob.token } });
  return r.json();
};
const ls = (k) => s.page.evaluate((key) => localStorage.getItem(key), k);
const hhmm = (d) => d.toTimeString().slice(0, 5);

describe("custom status", () => {
  it("\"Busy — In a meeting\" for 30 minutes, visible to others", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Set a status…");
    await s.page.selectOption('.modal select[aria-label="Presence"]', "busy");
    await s.page.fill(".modal input[maxlength='100']", "In a meeting");
    await s.page.selectOption('.modal select[aria-label="Clear status after"]', "30m");
    await s.page.click(".modal .btn.primary");
    await expect.poll(async () => (await serverPresence()).status_msg, { timeout: 40000, interval: 1000 }).toBe("Busy — In a meeting");
    const until = +(await ls("pticha.statusUntil"));
    expect(until - Date.now()).toBeGreaterThan(28 * 60e3);
    expect(until - Date.now()).toBeLessThan(31 * 60e3);
  });

  it("on expiry: status cleared and back to \"Online\"", async () => {
    await s.page.evaluate(() => localStorage.setItem("pticha.statusUntil", String(Date.now() - 1000)));
    await s.page.reload();
    await s.page.waitForSelector("#app:not(.hidden)");
    await expect.poll(() => ls("pticha.statusMsg"), { timeout: 10000 }).toBeNull();
    expect(await ls("pticha.presence")).toBe("online");
    await expect.poll(async () => (await serverPresence()).presence, { timeout: 60000, interval: 1000 }).toBe("online");
  });
});

describe("scheduled do not disturb", () => {
  const openPrefs = async () => { await s.page.click("#nb-me"); await s.page.click("#ctxmenu >> text=Preferences"); };

  it("during quiet hours: automatic switch to \"Busy\"", async () => {
    await openPrefs();
    const now = new Date();
    await s.page.fill('.quiet-hours input[aria-label="Start"]', hhmm(new Date(now - 3600e3)));
    await s.page.fill('.quiet-hours input[aria-label="End"]', hhmm(new Date(+now + 3600e3)));
    for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) await s.page.check(`.quiet-hours input[aria-label="${d}"]`);
    await s.page.check('.quiet-hours input[aria-label="Enable quiet hours"]');
    await expect.poll(() => ls("pticha.presence"), { timeout: 10000 }).toBe("busy");
    expect(await ls("pticha.autoBusy")).toBe("1");
  });

  it("end of quiet hours (disabled): back to the previous status", async () => {
    await s.page.uncheck('.quiet-hours input[aria-label="Enable quiet hours"]');
    await expect.poll(() => ls("pticha.presence"), { timeout: 10000 }).toBe("online");
    expect(await ls("pticha.autoBusy")).toBeNull();
    await s.page.click(".modal .btn.primary");
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
