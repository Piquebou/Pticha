// Interface language: system language (automatic), choice in the preferences, main process
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { launch, login, fx, roomItem } from "./helpers.js";

const require = createRequire(import.meta.url);
const AXE = require("axe-core").source;
const ROOT = new URL("../..", import.meta.url).pathname;
const ES = JSON.parse(readFileSync(join(ROOT, "locales/es.json"), "utf8"));
const FR = JSON.parse(readFileSync(join(ROOT, "locales/fr.json"), "utf8"));
let s;
beforeAll(async () => { s = await launch({ args: ["--lang=es-ES"] }); });     // Spanish system, "automatic" setting
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("interface in the system language (Spanish)", () => {
  it("sign-in screen translated, page language declared", async () => {
    await s.page.waitForSelector("#l-hs", { state: "visible" });
    expect(await s.page.evaluate(() => document.documentElement.lang)).toBe("es");
    expect((await s.page.textContent("#l-submit")).trim()).toBe(ES["Sign in"]);
  });

  it("after sign-in: navigation bar, home, account menu, preferences", async () => {
    await login(s.page, fx().users.alice);
    expect(await s.page.getAttribute("#nb-home", "title")).toBe(ES.Home);
    expect(await s.page.getAttribute("#nb-search-input", "placeholder")).toBe(ES["Search rooms"]);
    await s.page.click("#nb-me");
    const menu = await s.page.textContent("#ctxmenu");
    expect(menu).toContain(ES.Preferences);
    expect(menu).toContain(ES.Online);
    expect(menu).not.toContain("Preferences");
    await s.page.click(`#ctxmenu >> text=${ES.Preferences}`);
    await s.page.waitForSelector(".modal");
    expect(await s.page.textContent(".modal .modal-title")).toBe(ES.Preferences);
    expect(await s.page.textContent(".modal")).toContain(ES["Interface language"]);
  });

  it("accessibility in Spanish: no violation", async () => {
    await s.page.evaluate(AXE);
    const v = await s.page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } })).violations.map((x) => x.id));
    expect(v).toEqual([]);
  });

  it("the main process follows the language (tray menu)", async () => {
    expect(readFileSync(join(s.dir, "language"), "utf8")).toBe("es");
  });

  it("choosing French in the preferences: the interface switches to French", async () => {
    // the choice reloads the interface: wait for the reload to finish before checking anything
    await Promise.all([s.page.waitForEvent("load", { timeout: 30000 }), s.page.selectOption(`.modal select[aria-label="${ES["Interface language"]}"]`, "fr")]);
    await s.page.waitForFunction(() => document.documentElement.lang === "fr", null, { timeout: 30000 });
    await s.page.waitForSelector("#app:not(.hidden)", { timeout: 30000 });
    await expect.poll(() => s.page.getAttribute("#nb-home", "title")).toBe(FR.Home);
    await expect.poll(() => { try { return readFileSync(join(s.dir, "language"), "utf8"); } catch { return ""; } }).toBe("fr");
    await expect.poll(() => roomItem(s.page, `team-${fx().run}`).count(), { timeout: 30000 }).toBe(1);   // list shown again after the reload
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});

describe("interface in the system language (German)", () => {
  const DE = JSON.parse(readFileSync(join(ROOT, "locales/de.json"), "utf8"));
  let d;
  beforeAll(async () => { d = await launch({ args: ["--lang=de-DE"] }); });
  afterAll(async () => { await d?.close(); d?.cleanup(); });
  it("sign-in screen and account menu translated, no accessibility violation", async () => {
    await d.page.waitForSelector("#l-hs", { state: "visible" });
    expect(await d.page.evaluate(() => document.documentElement.lang)).toBe("de");
    expect((await d.page.textContent("#l-submit")).trim()).toBe(DE["Sign in"]);
    await login(d.page, fx().users.alice);
    expect(await d.page.getAttribute("#nb-home", "title")).toBe(DE.Home);
    await d.page.click("#nb-me");
    expect(await d.page.textContent("#ctxmenu")).toContain(DE.Preferences);
    await d.page.keyboard.press("Escape");
    await d.page.evaluate(AXE);
    const v = await d.page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } })).violations.map((x) => x.id));
    expect(v).toEqual([]);
    expect(d.errors).toEqual([]);
  });
});
