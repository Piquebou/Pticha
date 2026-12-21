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
