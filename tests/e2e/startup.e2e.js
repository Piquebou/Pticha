// Start-up and background: visible version, window kept in the notification area,
// large room list shown at once at start-up (encrypted index)
import { describe, it, expect, afterAll } from "vitest";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, login, fx, quitLikeUser, sendAs } from "./helpers.js";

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

  it("closing the window puts it in the notification area: pticha keeps running", async () => {
    await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await new Promise((r) => setTimeout(r, 1000));
    expect(s.app.process().exitCode).toBeNull();
    expect(await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([false]);
    // starting pticha again (second instance) or clicking the icon shows the window again: same path (showWindow)
    await s.app.evaluate(({ app }) => app.emit("second-instance"));
    await expect.poll(() => s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
  });

  it("option off: closing the window quits pticha", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Preferences");
    await s.page.locator("label.toggle-row", { hasText: "Keep pticha running" }).locator("input").uncheck();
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
    const cb = s.page.locator('input[aria-label="Start pticha when the computer starts"]');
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
  it("data folder and application name: \"pticha\"", async () => {
    const cfg = mkdtempSync(join(tmpdir(), "pticha-appdata-"));
    const s = await launch({ userDataDir: false, env: { XDG_CONFIG_HOME: cfg } });   // data folder chosen by the application
    try {
      const r = await s.app.evaluate(({ app }) => ({ name: app.getName(), dir: app.getPath("userData") }));
      expect(r.name).toBe("pticha");
      expect(r.dir).toMatch(/\/pticha$/);
    } finally { await s.close(); rmSync(cfg, { recursive: true, force: true }); }
  });
});

describe("sign-in: native OIDC server that also accepts passwords", () => {
  // The test Synapse is presented as a native OIDC server (auth_metadata answered here),
  // while its login flows still list "m.login.password" (Matrix Authentication Service with passwords enabled)
  const metadata = (hs) => ({
    issuer: hs + "/", authorization_endpoint: hs + "/oauth/authorize", token_endpoint: hs + "/oauth/token", registration_endpoint: hs + "/oauth/register",
    revocation_endpoint: hs + "/oauth/revoke", response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
    response_modes_supported: ["query", "fragment"], code_challenge_methods_supported: ["S256"],
  });
  const openSignIn = async (s, flows) => {
    await s.page.route("**/_matrix/client/v1/auth_metadata", (r) => r.fulfill({ json: metadata(fx().hs) }));
    if (flows) await s.page.route("**/_matrix/client/v3/login", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { flows } }) : r.fallback()));
    await s.page.waitForSelector("#l-hs", { state: "visible" });
    await s.page.fill("#l-hs", fx().hs);
    await s.page.waitForSelector("#l-sso-box:not(.hidden) .btn.primary", { timeout: 15000 });
  };

  it("\"Continue\" (OIDC, preferred) and the user name / password form; password sign-in works", async () => {
    const s = await launch();
    try {
      await openSignIn(s);
      expect((await s.page.textContent("#l-sso-box .btn.primary")).trim()).toBe("Continue");
      await expect.poll(() => s.page.isVisible("#l-pw-box"), { timeout: 15000 }).toBe(true);
      expect(await s.page.isVisible("#l-sep")).toBe(true);
      await s.page.fill("#l-user", fx().users.alice.name);
      await s.page.fill("#l-pass", fx().password);
      await s.page.click("#l-submit");
      await s.page.waitForSelector("#app:not(.hidden)", { timeout: 30000 });
      expect(await s.page.textContent("#home-server")).toContain(fx().users.alice.userId);
    } finally { await s.close(); s.cleanup(); }
  });

  it("server without passwords: OIDC only, no form that would fail", async () => {
    const s = await launch();
    try {
      await openSignIn(s, [{ type: "m.login.sso" }, { type: "m.login.token" }]);
      await s.page.waitForTimeout(1000);
      expect(await s.page.isVisible("#l-pw-box")).toBe(false);
      expect(await s.page.isVisible("#l-sep")).toBe(false);
    } finally { await s.close(); s.cleanup(); }
  });
});

describe("notifications turned off for the whole account on the server", () => {
  const master = async (method, enabled) => (await fetch(`${fx().hs}/_matrix/client/v3/pushrules/global/override/.m.rule.master/enabled`, {
    method, headers: { Authorization: "Bearer " + fx().users.frank.token, "Content-Type": "application/json" }, ...(method === "PUT" ? { body: JSON.stringify({ enabled }) } : {}) })).json();

  it("warned at start-up and in the preferences; \"Turn back on\" re-enables them on the server", async () => {
    await master("PUT", true);
    expect((await master("GET")).enabled).toBe(true);
    const s = await launch();
    try {
      await login(s.page, fx().users.frank);
      await expect.poll(() => s.page.textContent(".modal header").catch(() => ""), { timeout: 20000 }).toContain("Notifications turned off");
      await s.page.click(".modal footer .btn.secondary");                    // Later
      await s.page.waitForSelector(".modal", { state: "detached" });
      await s.page.click("#nb-me");
      await s.page.click("#ctxmenu >> text=Preferences");
      const warning = s.page.locator(".modal .server-notif-off");
      await expect.poll(() => warning.textContent(), { timeout: 10000 }).toContain(fx().users.frank.userId);
      await warning.locator("button").click();
      await expect.poll(async () => (await master("GET")).enabled, { timeout: 15000 }).toBe(false);
      await expect.poll(() => warning.count()).toBe(0);
      expect(s.errors).toEqual([]);
    } finally { await s.close(); s.cleanup(); }
  });
});

describe("account set to \"mentions only\" (the server counts nothing)", () => {
  const RULES = [".m.rule.message", ".m.rule.encrypted", ".m.rule.room_one_to_one", ".m.rule.encrypted_room_one_to_one"];
  const rule = (id, method = "GET", body) => fetch(`${fx().hs}/_matrix/client/v3/pushrules/global/underride/${id}/actions`, {
    method, headers: { Authorization: "Bearer " + fx().users.frank.token, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());

  it("unread messages still show the room in bold with a dot; the preferences switch the account to every message", async () => {
    for (const id of RULES) await rule(id, "PUT", { actions: [] });
    await sendAs(fx().users.bob, fx().rooms.quiet, { msgtype: "m.text", body: "no notification for this one" });
    const s = await launch();
    try {
      await login(s.page, fx().users.frank);
      const item = s.page.locator(`#room-list .sb-item[data-room="${fx().rooms.quiet}"]`);
      await expect.poll(() => item.getAttribute("class"), { timeout: 20000 }).toContain("unread");
      expect(await item.locator(".badge.dot").count()).toBe(1);                  // a dot, no count
      await s.page.click("#nb-me");
      await s.page.click("#ctxmenu >> text=Preferences");
      const sel = s.page.locator('.modal select[aria-label="Notifications for this account"]');
      await expect.poll(() => sel.inputValue(), { timeout: 10000 }).toBe("mentions");
      await sel.selectOption("all");
      for (const id of RULES) await expect.poll(async () => (await rule(id)).actions || [], { timeout: 15000 }).toContain("notify");
      await s.page.click(".modal footer .btn.primary");
      // a new message now counts (badge with a number)
      await sendAs(fx().users.bob, fx().rooms.quiet, { msgtype: "m.text", body: "this one notifies" });
      await expect.poll(() => item.locator(".badge:not(.dot)").textContent().catch(() => ""), { timeout: 20000 }).toMatch(/\d/);
      expect(s.errors).toEqual([]);
    } finally { await s.close(); s.cleanup(); }
  });
});

