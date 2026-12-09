// Start-up and background: visible version, window kept in the notification area,
// large room list shown at once at start-up (encrypted index)
import { describe, it, expect, afterAll } from "vitest";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, login, fx, quitLikeUser } from "./helpers.js";

const VERSION = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;

describe("version and notification area", () => {
  let s;
  afterAll(async () => { await s?.close(); s?.cleanup(); });

  it("the version number is visible in the sidebar and in \"About\"", async () => {
    s = await launch();
    await login(s.page, fx().users.alice);
    await expect.poll(() => s.page.textContent("#sync-state .sb-version"), { timeout: 10000 }).toBe("v" + VERSION);
    await s.page.click("#nb-me");
    await s.page.click(`#ctxmenu >> text=About — version ${VERSION}`);
    await expect.poll(() => s.page.textContent(".modal .about-version")).toBe("Version " + VERSION);
    await s.page.click(".modal .btn.primary");                         // Close
    await s.page.waitForSelector(".modal", { state: "detached" });
  });

  it("closing the window puts it in the notification area: Pticha keeps running", async () => {
    await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await new Promise((r) => setTimeout(r, 1000));
    expect(s.app.process().exitCode).toBeNull();
    expect(await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([false]);
    // starting Pticha again (second instance) or clicking the icon shows the window again: same path (showWindow)
    await s.app.evaluate(({ app }) => app.emit("second-instance"));
    await expect.poll(() => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
  });

  it("option off: closing the window quits Pticha", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Preferences");
    await s.page.locator("label.toggle-row", { hasText: "Keep Pticha running" }).locator("input").uncheck();
    await s.page.click(".modal .btn.primary");                         // Close
    await s.page.waitForTimeout(300);
    const exited = new Promise((r) => s.app.process().once("exit", r));
    await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await exited;
    s.cleanup(); s = null;
  });
});

describe("large room list at start-up", () => {
  let s;
  afterAll(async () => { await s?.close(); s?.cleanup(); });

  it("100 rooms: shown at once from the index, without progressive filling", async () => {
    s = await launch();
    const profile = s.dir;
    await login(s.page, fx().users.dave);
    await s.page.waitForFunction(() => document.querySelectorAll("#room-list .sb-item").length >= 100, null, { timeout: 60000 });
    await s.page.waitForTimeout(1000);
    await quitLikeUser(s);

    s = await launch({ profile });
    // encrypted index: no readable room name in local storage
    const stored = await s.page.evaluate(() => localStorage.getItem("pticha.roomIndex"));
    expect(JSON.parse(stored)).toMatchObject({ v: 2 });
    expect(stored).not.toContain("room-0");

    // number of rooms shown, sampled on every frame from the very start of loading
    await s.page.context().addInitScript(() => {
      const t0 = performance.now(); window.__counts = [];
      const tick = () => {
        const n = document.querySelectorAll("#room-list .sb-item").length;
        if (window.__counts.at(-1)?.[1] !== n) window.__counts.push([Math.round(performance.now() - t0), n]);
        if (performance.now() - t0 < 10000) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await s.page.reload();
    await s.page.waitForFunction(() => !document.querySelector("#room-list.from-index") && document.querySelectorAll("#room-list .sb-item").length >= 100, null, { timeout: 30000 });
    await s.page.waitForTimeout(1500);
    const counts = await s.page.evaluate(() => window.__counts);
    const partial = counts.filter(([, n]) => n > 0 && n < 100);
    expect(partial, JSON.stringify(counts)).toEqual([]);           // never a partial list
    expect(counts.find(([, n]) => n >= 100)[0]).toBeLessThan(1000); // full list (index) in less than a second
    expect(s.errors).toEqual([]);
  });

  it("a room clicked in the index opens as soon as the list is ready", async () => {
    await s.page.reload();
    await s.page.waitForSelector("#room-list.from-index .sb-item");
    await s.page.locator("#room-list .sb-item", { hasText: "room-005" }).click();
    await expect.poll(() => s.page.textContent("#rh-name").catch(() => ""), { timeout: 30000 }).toContain("room-005");
  });
});

describe("start with the computer (option)", () => {
  let s, cfg;
  afterAll(async () => { await s?.close(); s?.cleanup(); if (cfg) rmSync(cfg, { recursive: true, force: true }); });

  it("off by default; on: start-up entry created (minimised start); off: removed", async () => {
    cfg = mkdtempSync(join(tmpdir(), "pticha-xdg-"));             // test configuration folder (not the system one)
    s = await launch({ env: { XDG_CONFIG_HOME: cfg } });
    await login(s.page, fx().users.alice);
    const file = join(cfg, "autostart", "pticha.desktop");
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Preferences");
    const cb = s.page.locator('input[aria-label="Start Pticha when the computer starts"]');
    await expect.poll(() => cb.isEnabled()).toBe(true);
    expect(await cb.isChecked()).toBe(false);
    expect(existsSync(file)).toBe(false);
    await cb.check();
    await expect.poll(() => existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toMatch(/^Exec=".+" --hidden$/m);
    await cb.uncheck();
    await expect.poll(() => existsSync(file)).toBe(false);
    await s.page.click(".modal .btn.primary");
  });
});

describe("application identity", () => {
  it("data folder and application name: \"Pticha\"", async () => {
    const cfg = mkdtempSync(join(tmpdir(), "pticha-appdata-"));
    const s = await launch({ userDataDir: false, env: { XDG_CONFIG_HOME: cfg } });   // data folder chosen by the application
    try {
      const r = await s.app.evaluate(({ app }) => ({ name: app.getName(), dir: app.getPath("userData") }));
      expect(r.name).toBe("Pticha");
      expect(r.dir).toMatch(/\/Pticha$/);
    } finally { await s.close(); rmSync(cfg, { recursive: true, force: true }); }
  });
});
