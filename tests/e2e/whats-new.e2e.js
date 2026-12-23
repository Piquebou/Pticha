// "What's new": after an update, the notable changes of the new versions are shown once; also from the account menu
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, VERSION, axeViolations } from "./helpers.js";

let s;
const dialog = () => s.page.locator(".modal", { hasText: "What's new in pticha" });
beforeAll(async () => {
  s = await launch();
  // the browser opened by "All changes" is replaced: the address is noted
  await s.app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openExternal = async (u) => { globalThis.__opened.push(u); }; });
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("what's new", () => {
  it("after an update from 1.2.2: the versions since then, newest first", async () => {
    await login(s.page, fx().users.carol, { lastSeen: "1.2.2" });
    await dialog().waitFor({ timeout: 30000 });
    expect(await dialog().locator("h2").textContent()).toBe(`What's new in pticha ${VERSION}`);
    const versions = await dialog().locator(".whats-new h3").allTextContents();
    expect(versions[0]).toBe(`Version ${VERSION}`);
    expect(versions).toContain("Version 1.2.3");
    expect(versions).not.toContain("Version 1.2.2");
    expect(await dialog().locator("li").count()).toBeGreaterThan(2);
    expect(await axeViolations(s.page)).toEqual([]);
  });
  it("\"All changes\" opens the change log of the project", async () => {
    await dialog().locator("footer >> text=All changes").click();
    await expect.poll(() => s.app.evaluate(() => globalThis.__opened)).toEqual(["https://github.com/Piquebou/Pticha/blob/main/CHANGELOG.md"]);
    await dialog().locator("footer >> text=Close").click();
    expect(await s.page.evaluate(() => localStorage.getItem("pticha.lastVersion"))).toBe(VERSION);
  });
  it("shown only once: not again at the next start", async () => {
    await s.page.reload();
    await s.page.waitForFunction(() => document.querySelectorAll("#room-list .sb-item").length > 0, null, { timeout: 30000 });
    await s.page.waitForTimeout(5000);
    expect(await dialog().count()).toBe(0);
  });
  it("available at any time from the account menu", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=What's new");
    await dialog().waitFor();
    expect(await dialog().locator(".whats-new h3").first().textContent()).toBe(`Version ${VERSION}`);
    await s.page.keyboard.press("Escape");
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
