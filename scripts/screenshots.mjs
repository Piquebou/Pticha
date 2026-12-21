// Screenshots and demo animation of the README and the website, taken in the real application with fictional
// data on a local test Matrix server (no personal data). Reproducible: run it again after an interface change.
//
//   PTICHA_E2E_HS=http://localhost:8008 PTICHA_E2E_SECRET=<registration_shared_secret> node scripts/screenshots.mjs
//
// Output: docs/screenshots/*.png (2× resolution, compressed with pngquant when installed) and docs/screenshots/demo.gif
// (needs ffmpeg). The demo accounts are created or reset on every run; their previous rooms are left.
import { _electron } from "playwright-core";
import { createRequire } from "node:module";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, readdirSync, renameSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const ELECTRON = require("electron");
const APP = new URL("..", import.meta.url).pathname;
const OUT = join(APP, "docs", "screenshots");
const HS = (process.env.PTICHA_E2E_HS || "http://localhost:8008").replace(/\/$/, "");
const SECRET = process.env.PTICHA_E2E_SECRET;
if (!SECRET) { console.error("PTICHA_E2E_SECRET missing (registration_shared_secret of the test Synapse server)."); process.exit(1); }
const PASSWORD = "Demo-" + randomBytes(12).toString("base64url");
const q = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, { token, body, raw, type } = {}) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = await fetch(HS + path, { method, body: raw ?? (body ? JSON.stringify(body) : undefined),
      headers: { "Content-Type": type || "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) } });
    if (r.status === 429) { await sleep(((await r.json().catch(() => ({}))).retry_after_ms || 500) + 50); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j)}`);
    return j;
  }
  throw new Error("server rate limit");
}

// ----- demo accounts (fictional people) -----
const PEOPLE = { emma: "Emma Wilson", liam: "Liam Chen", sofia: "Sofia Rossi", noah: "Noah Okafor", mia: "Mia Novak" };

async function adminToken() {
  const user = "shots" + Date.now().toString(36);
  const { nonce } = await api("GET", "/_synapse/admin/v1/register");
  const mac = createHmac("sha1", SECRET).update([nonce, user, PASSWORD, "admin"].join("\0")).digest("hex");
  return (await api("POST", "/_synapse/admin/v1/register", { body: { nonce, username: user, password: PASSWORD, admin: true, mac } })).access_token;
}

async function demoUsers() {
  const admin = await adminToken();
  const server = (await api("GET", "/_matrix/client/v3/account/whoami", { token: admin })).user_id.split(":").slice(1).join(":");
  const users = {};
  for (const [name, displayname] of Object.entries(PEOPLE)) {
    const userId = `@${name}:${server}`;
    // created, or reset (new password) when it already exists
    await api("PUT", `/_synapse/admin/v2/users/${q(userId)}`, { token: admin, body: { password: PASSWORD, logout_devices: true, displayname, admin: false, deactivated: false } });
    const { access_token: token } = await api("POST", "/_matrix/client/v3/login", { body: { type: "m.login.password", identifier: { type: "m.id.user", user: name }, password: PASSWORD } });
    // a fresh start: previous demo rooms left and forgotten
    for (const roomId of (await api("GET", "/_matrix/client/v3/joined_rooms", { token })).joined_rooms) {
      await api("POST", `/_matrix/client/v3/rooms/${q(roomId)}/leave`, { token, body: {} }).catch(() => {});
      await api("POST", `/_matrix/client/v3/rooms/${q(roomId)}/forget`, { token, body: {} }).catch(() => {});
    }
    await api("PUT", `/_matrix/client/v3/user/${q(userId)}/account_data/io.github.piquebou.pticha.welcome`, { token, body: { done: true, version: 1 } });
    users[name] = { userId, token, name, displayname };
  }
  return users;
}

const send = (u, roomId, content, type = "m.room.message") =>
  api("PUT", `/_matrix/client/v3/rooms/${q(roomId)}/send/${type}/${randomBytes(8).toString("hex")}`, { token: u.token, body: content }).then((r) => r.event_id);
const text = (body, extra = {}) => ({ msgtype: "m.text", body, ...extra });
const pill = (u) => `<a href="https://matrix.to/#/${u.userId}">@${u.displayname}</a>`;

async function room(owner, name, members, extra = {}) {
  const { room_id } = await api("POST", "/_matrix/client/v3/createRoom", { token: owner.token, body: { name, preset: "private_chat", invite: members.map((m) => m.userId), ...extra } });
  for (const m of members) await api("POST", `/_matrix/client/v3/join/${q(room_id)}`, { token: m.token, body: {} });
  return room_id;
}

async function seed(u) {
  const { emma, liam, sofia, noah, mia } = u;
  const everyone = [liam, sofia, noah, mia];
  const general = await room(emma, "general", everyone, { topic: "Company-wide announcements and chat" });
  const design = await room(sofia, "design", [emma, liam, noah, mia], { topic: "Brand, icons and interface" });
  const release = await room(noah, "release-1-2", [emma, liam, mia], { topic: "Release checklist" });
  await room(liam, "random", [emma, sofia, noah]);

  await send(emma, general, text("Welcome to the new workspace, everyone 👋"));
  await send(liam, general, text("Thanks! Much faster than the old tool."));
  await send(mia, general, { "org.matrix.msc3381.poll.start": {
    question: { "org.matrix.msc1767.text": "Team lunch on Thursday?" }, kind: "org.matrix.msc3381.poll.disclosed", max_selections: 1,
    answers: [{ id: "a", "org.matrix.msc1767.text": "Italian" }, { id: "b", "org.matrix.msc1767.text": "Thai" }, { id: "c", "org.matrix.msc1767.text": "Sandwiches in the park" }] },
  "org.matrix.msc1767.text": "Team lunch on Thursday?" }, "org.matrix.msc3381.poll.start");

  // design: the conversation of the main screenshots
  const icon = readFileSync(join(APP, "logo", "app-icon-180.png"));
  const { content_uri } = await api("POST", "/_matrix/media/v3/upload?filename=icon-proposal.png", { token: sofia.token, raw: icon, type: "image/png" });
  await send(sofia, design, text("Morning! Here is the new icon proposal 👇"));
  const img = await send(sofia, design, { msgtype: "m.image", body: "icon-proposal.png", url: content_uri, info: { mimetype: "image/png", w: 180, h: 180, size: icon.length } });
  const liked = await send(liam, design, text("Love the mustard, it stands out in the taskbar."));
  for (const [who, key] of [[noah, "👍"], [mia, "👍"], [emma, "👍"], [sofia, "❤️"]])
    await send(who, design, { "m.relates_to": { rel_type: "m.annotation", event_id: liked, key } }, "m.reaction");
  for (const [who, body] of [[liam, "Should the corners be a bit rounder?"], [sofia, "64 px at 280 looks right to me, same as the system icons."], [noah, "Agreed, let's keep it."]])
    await send(who, design, text(body, { "m.relates_to": { rel_type: "m.thread", event_id: img, is_falling_back: true, "m.in_reply_to": { event_id: img } } }));
  await send(noah, design, text("The exported sizes come from the build:\n```bash\nnpm run bundle\nnpx electron-builder --win nsis --x64\n```",
    { format: "org.matrix.custom.html", formatted_body: "The exported sizes come from the build:<pre><code class=\"language-bash\">npm run bundle\nnpx electron-builder --win nsis --x64\n</code></pre>" }));
  await send(mia, design, text(`@${emma.displayname} can you check the dark variant before Friday?`,
    { format: "org.matrix.custom.html", formatted_body: `${pill(emma)} can you check the dark variant before Friday?`, "m.mentions": { user_ids: [emma.userId] } }));

  // unread activity elsewhere (badges in the list)
  await send(noah, release, text("Installers are built, checksums attached ✅"));
  await send(liam, release, text("Tested on Windows 11 and Ubuntu 24.04, all good."));
  const dmLiam = await room(liam, "", [emma], { is_direct: true, preset: "trusted_private_chat" });
  await api("PUT", `/_matrix/client/v3/user/${q(emma.userId)}/account_data/m.direct`, { token: emma.token, body: { [liam.userId]: [dmLiam] } });
  await send(liam, dmLiam, text("Can you review my pull request when you have a minute?"));
  // a space grouping the team's rooms (bar of spaces on the left)
  const space = await room(emma, "Northwind", everyone, { creation_content: { type: "m.space" } });
  for (const [child, order] of [[general, "a"], [design, "b"], [release, "c"]])
    await api("PUT", `/_matrix/client/v3/rooms/${q(space)}/state/m.space.child/${q(child)}`, { token: emma.token, body: { via: [emma.userId.split(":")[1]], order } });
  return { general, design, release, space };
}

// ----- application -----
async function launch(scale) {
  const dir = mkdtempSync(join(tmpdir(), "pticha-shots-"));
  const app = await _electron.launch({ executablePath: ELECTRON,
    args: ["--no-sandbox", "--ozone-platform=headless", "--user-data-dir=" + dir, "--lang=en-GB", `--force-device-scale-factor=${scale}`, APP],
  });
  // simulated system keychain (as in the end-to-end tests)
  await app.evaluate(({ safeStorage }) => {
    safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.encryptString = (s) => Buffer.from("T:" + Buffer.from(s).toString("base64"));
    safeStorage.decryptString = (b) => Buffer.from(b.toString().slice(2), "base64").toString();
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 800));
  return { app, page, close: async () => { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); } };
}

async function signIn(page, user) {
  await page.waitForSelector("#l-hs", { state: "visible" });
  await page.fill("#l-hs", HS);
  await page.waitForTimeout(800);
  await page.fill("#l-user", user.name);
  await page.fill("#l-pass", PASSWORD);
  await page.click("#l-submit");
  await page.waitForSelector("#app:not(.hidden)", { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll("#room-list .sb-item").length >= 5, null, { timeout: 30000 });
}

const openRoom = async (page, name) => {
  await page.locator("#room-list .sb-item", { hasText: name }).first().click();
  await page.waitForSelector("#timeline .msg[data-id]");
  await page.waitForTimeout(1500);                               // images, avatars and receipts loaded
};
async function setTheme(page, label) {
  await page.click("#nb-prefs");
  await page.click(`.modal .appearance .seg button:has-text("${label}")`);
  await page.click('.modal footer button:has-text("Close")');
  await page.waitForSelector(".modal", { state: "detached" });
  await page.waitForTimeout(400);
}
const shot = async (page, name) => {
  await page.mouse.move(5, 795);                                 // no hover effect in the picture
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, name + ".png") });
  console.log("  ✔ " + name + ".png");
};

async function screenshots(u) {
  const { page, close } = await launch(2);
  try {
    await signIn(page, u.emma);
    await setTheme(page, "Light");                               // the theme follows the profile: the previous run may have left it dark
    await openRoom(page, "design");
    await shot(page, "conversation-light");
    // thread panel
    const img = page.locator("#timeline .msg[data-id]").filter({ has: page.locator(".m-attach img") }).first();
    await img.locator(".thread-summary, .m-thread").first().click().catch(async () => { await img.hover(); await img.locator('.m-toolbar button[title="Reply in thread"]').click(); });
    await page.waitForSelector("#contextbar .msg", { timeout: 15000 });
    await page.click("#jump-bottom").catch(() => {});
    await page.waitForTimeout(800);
    await shot(page, "thread-light");
    await page.click("#cb-close").catch(() => {});
    // dark theme
    await setTheme(page, "Dark");
    await shot(page, "conversation-dark");
    // search in every room
    await page.keyboard.press("Control+Shift+F");
    await page.fill("input[type=search]", "icon");
    await page.waitForSelector(".search-hit mark", { timeout: 15000 });
    await page.waitForTimeout(500);
    await shot(page, "search-dark");
    await setTheme(page, "Light");                               // back to the default theme in the profile
  } finally { await close(); }
}

async function demoGif(u) {
  if (!hasTool("ffmpeg")) return console.log("  (ffmpeg missing: no demo.gif)");
  const frames = mkdtempSync(join(tmpdir(), "pticha-frames-"));
  const { page, close } = await launch(1);
  const shots = [];
  let recording = false;
  // screen captures in a loop while the scene plays (Electron offers no video recording without a display)
  const recorder = async () => {
    while (recording) {
      const file = join(frames, String(shots.length).padStart(5, "0") + ".png");
      await page.screenshot({ path: file }).catch(() => {});
      shots.push({ file, t: Date.now() });
    }
  };
  try {
    await signIn(page, u.emma);
    await setTheme(page, "Light");
    await openRoom(page, "design");
    await page.mouse.move(5, 795);
    recording = true;
    const done = recorder();
    await page.waitForTimeout(1000);
    await page.click("#composer-area textarea");
    await page.keyboard.type("Looks great, merging it today 🎉", { delay: 60 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    const liked = page.locator("#timeline .msg[data-id]").filter({ has: page.locator(".m-body", { hasText: "Love the mustard" }) }).last();
    await liked.hover();
    await page.waitForTimeout(600);
    await liked.locator('.m-toolbar button[title="Add a reaction"]').click();
    await page.waitForTimeout(900);
    await page.click(".emoji-grid button >> nth=1");
    await page.waitForTimeout(1300);
    const mine = page.locator("#timeline .msg[data-id]").filter({ has: page.locator(".m-body", { hasText: "merging it today" }) }).last();
    await mine.hover();
    await page.waitForTimeout(500);
    await mine.locator('.m-toolbar button[title="Reply in thread"]').click();
    await page.waitForTimeout(800);
    await page.click("#contextbar textarea");
    await page.keyboard.type("Changelog updated ✅", { delay: 60 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(2500);
    recording = false;
    await done;
  } finally {
    recording = false;
    await close();
  }
  // each picture shown for its real duration
  const list = shots.map((f, i) => `file '${f.file}'\nduration ${(((shots[i + 1]?.t ?? f.t + 100) - f.t) / 1000).toFixed(3)}`).join("\n") + `\nfile '${shots.at(-1).file}'\n`;
  writeFileSync(join(frames, "list.txt"), list);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(frames, "list.txt"), "-vf",
    "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", "-loop", "0", join(OUT, "demo.gif")]);
  rmSync(frames, { recursive: true, force: true });
  console.log(`  ✔ demo.gif (${shots.length} pictures)`);
}
const hasTool = (t) => { try { execFileSync("sh", ["-c", `command -v ${t}`], { stdio: "ignore" }); return true; } catch { return false; } };

mkdirSync(OUT, { recursive: true });
console.log("Demo accounts and rooms…");
const users = await demoUsers();
await seed(users);
console.log("Screenshots…");
await screenshots(users);
console.log("Demo animation…");
await demoGif(users);
if (hasTool("pngquant")) {
  for (const f of readdirSync(OUT).filter((f) => f.endsWith(".png"))) {
    execFileSync("pngquant", ["--force", "--skip-if-larger", "--quality=80-95", "--ext", ".min.png", join(OUT, f)]);
    const min = join(OUT, f.replace(/\.png$/, ".min.png"));
    if (existsSync(min)) renameSync(min, join(OUT, f));
  }
}
console.log("Done: docs/screenshots/");
