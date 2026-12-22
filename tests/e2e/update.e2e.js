// New version notice: shown at the bottom of the list with a link to the release page, "Later" hides it,
// the option in Preferences turns it off
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx } from "./helpers.js";

let s;
beforeAll(async () => {
  s = await launch();
  // GitHub answer replaced: a newer version exists; opened links are recorded instead of opening a browser
  await s.app.evaluate(({ ipcMain, shell }) => {
    ipcMain.removeHandler("check-update");
    ipcMain.handle("check-update", () => ({ version: "9.9.9", url: "https://github.com/Piquebou/Pticha/releases/tag/v9.9.9" }));
    globalThis.__opened = [];
    shell.openExternal = async (u) => { globalThis.__opened.push(u); };
  });
  await login(s.page, fx().users.alice);
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

const note = () => s.page.locator("#update-note");
async function toggleOption() {
  await s.page.click("#nb-prefs");
  await s.page.click(".modal label.toggle-row:has-text('Tell me when a new version is available') input");
  await s.page.click('.modal footer button:has-text("Close")');
}

describe("new version notice", () => {
  it("appears with the version and opens the release page", async () => {
    await expect.poll(() => note().isVisible(), { timeout: 40000 }).toBe(true);
    expect(await note().textContent()).toContain("pticha 9.9.9 is available");
    await note().locator("button", { hasText: "Download" }).click();
    await expect.poll(() => s.app.evaluate(() => globalThis.__opened)).toEqual(["https://github.com/Piquebou/Pticha/releases/tag/v9.9.9"]);
  });
  it("\"Later\" hides it until the next version", async () => {
    await note().locator("button", { hasText: "Later" }).click();
    expect(await note().isVisible()).toBe(false);
    expect(await s.page.evaluate(() => localStorage.getItem("pticha.updateDismissed"))).toBe("9.9.9");
  });
  it("turned off in Preferences: no check, no notice", async () => {
    await s.page.evaluate(() => localStorage.removeItem("pticha.updateDismissed"));
    await toggleOption();                                                          // off
    expect(await note().isVisible()).toBe(false);
    await toggleOption();                                                          // on again: checked at once
    await expect.poll(() => note().isVisible(), { timeout: 15000 }).toBe(true);
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});

describe("new version notice turned off by the administrator (policy)", () => {
  let p;
  beforeAll(async () => {
    p = await launch({ env: { pticha_update_check: "0" } });
    // every request of the main process to GitHub is recorded
    await p.app.evaluate(({ net }) => {
      globalThis.__github = [];
      const fetch0 = net.fetch.bind(net);
      net.fetch = (url, opts) => { if (String(url).includes("api.github.com")) globalThis.__github.push(String(url)); return fetch0(url, opts); };
    });
    await login(p.page, fx().users.alice);
  });
  afterAll(async () => { await p?.close(); p?.cleanup(); });
  it("the option is greyed out, the notice never shows and GitHub is not contacted", async () => {
    await p.page.click("#nb-prefs");
    const row = p.page.locator(".modal label.toggle-row", { hasText: "Tell me when a new version is available" });
    expect(await row.textContent()).toContain("Turned off by your administrator.");
    expect(await row.locator("input").isDisabled()).toBe(true);
    await p.page.click('.modal footer button:has-text("Close")');
    await p.page.waitForTimeout(22000);                                   // the first check happens 20 s after start-up
    expect(await p.page.locator("#update-note.hidden").count()).toBe(1);
    expect(await p.app.evaluate(() => globalThis.__github)).toEqual([]);
    expect(p.errors).toEqual([]);
  });
});
