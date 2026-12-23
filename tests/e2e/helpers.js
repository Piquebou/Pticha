// End-to-end test helpers: launching the real Electron application, signing in, sending through the Matrix API
import { _electron } from "playwright-core";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { inject } from "vitest";

const require = createRequire(import.meta.url);
const ELECTRON = require("electron");               // path of the Electron executable
const APP = new URL("../..", import.meta.url).pathname;

export const fx = () => inject("e2e");
/** Version of the application under test. */
export const VERSION = require("../../package.json").version;

/** Simulates a system keychain (DPAPI / Keychain / secret service) in the main process. */
const mockKeychain = ({ safeStorage }) => {
  safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
  safeStorage.isEncryptionAvailable = () => true;
  safeStorage.encryptString = (s) => Buffer.from("T:" + Buffer.from(s).toString("base64"));
  safeStorage.decryptString = (b) => Buffer.from(b.toString().slice(2), "base64").toString();
};

/** Starts pticha with a fresh profile (or the given one). */
export async function launch({ profile, keychain = true, env = {}, args = [], userDataDir = true } = {}) {
  const dir = profile || mkdtempSync(join(tmpdir(), "pticha-e2e-"));
  const app = await _electron.launch({ executablePath: ELECTRON, env: { ...process.env, ...env },
    // English interface by default; pass "--lang=fr-FR" or "--lang=es-ES" to test another language
    args: ["--no-sandbox", "--ozone-platform=headless", ...(userDataDir ? ["--user-data-dir=" + dir] : []), ...(args.some((a) => a.startsWith("--lang=")) ? [] : ["--lang=en-GB"]), APP, ...args] });
  if (keychain) await app.evaluate(mockKeychain);
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1366, 800));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { app, page, dir, errors, close: async () => { await app.close().catch(() => {}); }, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Quits pticha like the user does ("Quit" in the tray menu) and waits for the process to end. */
export async function quitLikeUser(s) {
  const exited = new Promise((r) => s.app.process().once("exit", r));
  await s.app.evaluate(({ app }) => app.quit());
  await exited;
}

/**
 * Signs in with user name / password on the sign-in screen. lastSeen: version pticha remembers from its previous start
 * (by default the one under test: no "What's new" after the sign-in; null = nothing remembered).
 */
export async function login(page, user, { hs = fx().hs, lastSeen = VERSION } = {}) {
  await page.waitForSelector("#l-hs", { state: "visible" });
  await page.evaluate((v) => (v == null ? localStorage.removeItem("pticha.lastVersion") : localStorage.setItem("pticha.lastVersion", v)), lastSeen);
  await page.fill("#l-hs", hs);
  await page.waitForTimeout(800);
  await page.fill("#l-user", user.name);
  await page.fill("#l-pass", fx().password);
  await page.click("#l-submit");
  await page.waitForSelector("#app:not(.hidden)", { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll("#room-list .sb-item").length > 0, null, { timeout: 30000 });
}

/** axe-core violations (WCAG 2.0/2.1 levels A and AA, best practices) of the displayed page. */
export async function axeViolations(page) {
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(require("axe-core").source);
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }))
    .violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`));
}

/** Sends a message through the Matrix API (on behalf of another user). */
export async function sendAs(user, roomId, content) {
  const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${randomBytes(8).toString("hex")}`,
    { method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer " + user.token }, body: JSON.stringify(content) });
  if (!r.ok) throw new Error("send: " + r.status);
  return (await r.json()).event_id;
}

/** Matrix account data of a user. */
export async function accountData(user, type) {
  const r = await fetch(`${fx().hs}/_matrix/client/v3/user/${encodeURIComponent(user.userId)}/account_data/${type}`, { headers: { Authorization: "Bearer " + user.token } });
  return r.ok ? r.json() : null;
}

export const roomItem = (page, name) => page.locator("#room-list .sb-item", { hasText: name });
