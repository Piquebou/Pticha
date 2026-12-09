// Accessibility: automatic axe-core audit (WCAG 2.1 A/AA rules) on the main screens,
// in light, dark and high-contrast themes; keyboard navigation; interface size
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "node:module";
import { launch, login, fx, roomItem, sendAs } from "./helpers.js";

const require = createRequire(import.meta.url);
const AXE = require("axe-core").source;
const MOD = process.platform === "darwin" ? "Meta" : "Control";

/** axe violations (WCAG 2.0/2.1 levels A and AA) of the displayed page. */
async function audit(page) {
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(AXE);
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }))
    .violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`));
}

describe("sign-in screen", () => {
  it("no violation", async () => {
    const s = await launch();
    try { expect(await audit(s.page)).toEqual([]); } finally { await s.close(); s.cleanup(); }
  });
});

describe("application", () => {
  let s;
  beforeAll(async () => {
    // room long enough to scroll (message area focusable with the keyboard)
    for (let i = 0; i < 40; i++) await sendAs(fx().users.bob, fx().rooms.general, { msgtype: "m.text", body: `filler message ${i}` });
    s = await launch(); await login(s.page, fx().users.alice);
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.waitForSelector("#composer-area textarea");
    await s.page.waitForTimeout(1000);
  });
  afterAll(async () => { await s?.close(); s?.cleanup(); });
  const setPref = (k, v) => s.page.evaluate(([key, val]) => {
    const p = JSON.parse(localStorage.getItem("pticha.prefs") || "{}"); p[key] = val; localStorage.setItem("pticha.prefs", JSON.stringify(p));
  }, [k, v]);

  for (const [label, theme, contrast] of [["light", "light", false], ["dark", "dark", false], ["high-contrast light", "light", true], ["high-contrast dark", "dark", true]]) {
    it(`room and preferences, ${label} theme: no violation (contrast included)`, async () => {
      await s.page.evaluate(([t, c]) => { document.documentElement.dataset.theme = t; document.documentElement.dataset.contrast = c ? "high" : ""; }, [theme, contrast]);
      const room = await audit(s.page);
      await s.page.click("#nb-me");
      await s.page.click("#ctxmenu >> text=Preferences");
      await s.page.waitForSelector(".modal");
      const prefsDlg = await audit(s.page);
      await s.page.click(".modal footer .btn.primary");
      await s.page.waitForSelector(".modal", { state: "detached" });
      expect({ room, prefsDlg }).toEqual({ room: [], prefsDlg: [] });
    });
  }

  it("keyboard: conversation list (Tab, Enter), menus (arrows, Escape gives focus back)", async () => {
    await s.page.evaluate(() => { document.documentElement.dataset.theme = "light"; document.documentElement.dataset.contrast = ""; });
    const item = roomItem(s.page, `club-${fx().run}`).or(roomItem(s.page, `team-${fx().run}`)).first();
    await item.focus();
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.locator("#room-list .sb-item[aria-current=true]").count()).toBe(1);
    await s.page.focus("#nb-me");
    await s.page.keyboard.press("Enter");
    await expect.poll(() => s.page.evaluate(() => document.activeElement?.getAttribute("role"))).toMatch(/^menuitem/);
    await s.page.keyboard.press("ArrowDown");
    await s.page.keyboard.press("Escape");
    await expect.poll(() => s.page.evaluate(() => document.activeElement?.id)).toBe("nb-me");
  });

  it("dialog: role, title, focus kept inside", async () => {
    await s.page.keyboard.press(`${MOD}+/`);
    const dlg = s.page.locator('.modal[role="dialog"][aria-modal="true"]');
    await expect.poll(() => dlg.count()).toBe(1);
    const labelled = await dlg.getAttribute("aria-labelledby");
    expect(await s.page.textContent("#" + labelled)).toBe("Keyboard shortcuts");
    // initial focus is put in the dialog (Close button) before any keyboard navigation
    await expect.poll(() => s.page.evaluate(() => !!document.activeElement?.closest(".modal"))).toBe(true);
    for (let i = 0; i < 6; i++) await s.page.keyboard.press("Tab");
    expect(await s.page.evaluate(() => !!document.activeElement?.closest(".modal"))).toBe(true);
    await s.page.keyboard.press("Escape");
  });

  it("interface size: Ctrl+= / Ctrl+0", async () => {
    await s.page.locator("#nb-home").focus();
    await s.page.keyboard.press(`${MOD}+=`);
    await expect.poll(() => s.page.evaluate(() => JSON.parse(localStorage.getItem("pticha.prefs")).uiScale)).toBe(110);
    await expect.poll(() => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1.1);
    await s.page.keyboard.press(`${MOD}+0`);
    await expect.poll(() => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1);
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
