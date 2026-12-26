const { app, BrowserWindow, protocol, net, shell, ipcMain, Menu, Tray, Notification, nativeImage, safeStorage, session, nativeTheme, clipboard, screen } = require("electron");
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const http = require("http");
const { pathToFileURL } = require("url");
const { CHANGELOG_URL, readPolicies, isAudioOnlyRequest, newerRelease, cleanNotification, cleanReply, popupBounds, contextMenuItems, APP_NAME, mainText, isValidLanguage, autostartDesktopEntry, resolveAppPath, isTrustedFrameUrl, isValidLoopbackPath, isExternalUrl, isValidKeyName, isValidThemeMode, isAllowedPermission, clampBadge } = require("./main-utils");

// Privileged "app://" scheme: allows fetch() of the encryption WASM and persistent IndexedDB
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();

const isMac = process.platform === "darwin";
let win;
let quitting = false;
let micArmedUntil = 0;          // voice message: the next microphone request is allowed until this time
let tray = null;

// Menu: essential on macOS (Cmd+C/V/X/A/Q go through the Edit menu)
function buildMenu() {
  if (!isMac) return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: APP_NAME, submenu: [{ role: "about", label: mainText(uiLang, "about") }, { type: "separator" }, { role: "services" }, { type: "separator" },
      { role: "hide", label: mainText(uiLang, "hide") }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit", label: mainText(uiLang, "quitApp") }] },
    { role: "editMenu" },
    { label: mainText(uiLang, "view"), submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
  ]));
}

// Remembered theme (light / dark / system): avoids a colour flash at start-up
const themeFile = () => path.join(app.getPath("userData"), "theme-mode");
function savedThemeMode() {
  try { const m = fs.readFileSync(themeFile(), "utf8").trim(); return isValidThemeMode(m) ? m : "light"; } catch { return "light"; }
}

// Notification area (Windows: bottom right; Linux: depends on the desktop) — macOS keeps the Dock icon.
// Closing the window hides it: pticha stays connected and keeps notifying; "Quit" from the icon.
const closeToTrayFile = () => path.join(app.getPath("userData"), "close-to-tray");
function closeToTray() {
  try { return fs.readFileSync(closeToTrayFile(), "utf8").trim() !== "0"; } catch { return true; }   // on by default
}
const trayIcon = (unread) => nativeImage.createFromPath(path.join(__dirname, "renderer", unread ? "tray-unread.png" : "tray.png"));
function showWindow() {
  if (!win || win.isDestroyed()) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
// Interface language (sent by the window, remembered for the next start)
const langFile = () => path.join(app.getPath("userData"), "language");
let uiLang = "en";
try { const l = fs.readFileSync(langFile(), "utf8").trim(); if (isValidLanguage(l)) uiLang = l; } catch {}
function trayMenu() {
  return Menu.buildFromTemplate([
    { label: mainText(uiLang, "open"), click: showWindow },
    { type: "separator" },
    { label: "pticha " + app.getVersion(), enabled: false },
    { label: mainText(uiLang, "quit"), click: () => { quitting = true; app.quit(); } },
  ]);
}
function createTray() {
  if (isMac || tray) return;
  // Linux without a display (server, automated tests): GTK cannot create an icon
  if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return;
  tray = new Tray(trayIcon(false));
  tray.setToolTip("pticha " + app.getVersion());
  tray.setContextMenu(trayMenu());
  tray.on("click", showWindow);           // Windows: a click on the icon reopens the window
}
function setTrayUnread(count) {
  if (!tray) return;
  tray.setImage(trayIcon(count > 0));
  tray.setToolTip(`pticha ${app.getVersion()}` + (count ? ` — ${mainText(uiLang, "unread", count)}` : ""));
}
/** First time in the background: explain where pticha went (only once). */
function hiddenNotice() {
  const flag = path.join(app.getPath("userData"), "tray-notice");
  if (fs.existsSync(flag) || !Notification.isSupported()) return;
  try { fs.writeFileSync(flag, "1"); } catch {}
  new Notification({ title: mainText(uiLang, "activeTitle"), body: mainText(uiLang, tray ? "activeTray" : "activeNoTray") }).show();
}

// Start with the computer (option, off by default): pticha starts minimised
// in the notification area ("--hidden"). Windows / macOS: system setting; Linux: ~/.config/autostart.
const startHidden = process.argv.includes("--hidden") || (isMac && app.getLoginItemSettings().wasOpenedAtLogin);
const linuxAutostartFile = () => path.join(process.env.XDG_CONFIG_HOME || path.join(app.getPath("home"), ".config"), "autostart", "pticha.desktop");
// Real path of the executable (Windows portable version: the original executable; AppImage: the .AppImage file)
const launcherPath = () => process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath;
function getAutostart() {
  if (process.platform === "linux") return fs.existsSync(linuxAutostartFile());
  return app.getLoginItemSettings({ path: launcherPath(), args: ["--hidden"] }).openAtLogin;
}
const autostartFlag = () => path.join(app.getPath("userData"), "autostart");
// Option enabled: the start-up entry is rewritten on each start (the executable may have moved, e.g. AppImage)
function refreshAutostart() {
  if (fs.existsSync(autostartFlag())) setAutostart(true);
}
function setAutostart(enabled) {
  try { if (enabled) fs.writeFileSync(autostartFlag(), "1"); else fs.rmSync(autostartFlag(), { force: true }); } catch {}
  if (process.platform === "linux") {
    const f = linuxAutostartFile();
    if (!enabled) { try { fs.unlinkSync(f); } catch {} return; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, autostartDesktopEntry(launcherPath()), { mode: 0o644 });
    return;
  }
  app.setLoginItemSettings({ openAtLogin: enabled, path: launcherPath(), args: ["--hidden"] });
}

// Quick-reply window (Windows / Linux option): small, frameless, always on top, bottom right
let popup = null;
function showPopup(d) {
  if (!popup || popup.isDestroyed()) {
    popup = new BrowserWindow({
      width: 380, height: 60, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: true, backgroundColor: nativeTheme.shouldUseDarkColors ? "#1e2227" : "#ffffff",
      title: "pticha",
      webPreferences: { preload: path.join(__dirname, "notify-preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: true },
    });
    popup.setAlwaysOnTop(true, "pop-up-menu");
    popup.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    popup.webContents.on("will-navigate", (e) => e.preventDefault());
    popup.webContents.on("will-attach-webview", (e) => e.preventDefault());
    const ready = popup.loadURL("app://local/notify.html");
    popup.pending = ready.then(() => {});
    popup.on("closed", () => { popup = null; });
  }
  popup.pending.then(() => { if (popup && !popup.isDestroyed()) popup.webContents.send("popup-add", d); });
}

function createWindow() {
  nativeTheme.themeSource = savedThemeMode();
  win = new BrowserWindow({
    // automatic start: minimised to the notification area (when it exists, otherwise a normal window)
    show: !(startHidden && (tray || isMac)),
    width: 1280,
    height: 820,
    minWidth: 820,
    minHeight: 520,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1e2227" : "#e4e6ea",
    title: "pticha",
    ...(isMac ? {} : { icon: path.join(__dirname, "renderer", "icon.png") }),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: true,
    },
  });
  win.loadURL("app://local/index.html");
  // the quick-reply window must not keep pticha running once the main window is gone
  win.on("closed", () => { if (popup && !popup.isDestroyed()) popup.destroy(); });

  // External links -> default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isTrustedFrameUrl(url)) { e.preventDefault(); if (isExternalUrl(url)) shell.openExternal(url); }
  });
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  // Right-click menu: copy / paste, spelling, links and images (the interface's own menus prevent this one)
  win.webContents.on("context-menu", (e, params) => {
    const items = contextMenuItems(params);
    if (!items.length) return;
    const wc = win.webContents;
    const actions = {
      suggest: (it) => wc.replaceMisspelling(it.word),
      addToDictionary: (it) => wc.session.addWordToSpellCheckerDictionary(it.word),
      copyLink: () => clipboard.writeText(params.linkURL),
      copyImage: () => wc.copyImageAt(params.x, params.y),
    };
    Menu.buildFromTemplate(items.map((it) => it === "-" ? { type: "separator" } : {
      label: it.id === "suggest" ? it.word : mainText(uiLang, it.id),
      ...(it.role ? { role: it.role } : { click: () => actions[it.id](it) }),
      ...(it.enabled === false ? { enabled: false } : {}),
    })).popup({ window: win });
  });
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type === "keyDown" && (input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i")))
      win.webContents.toggleDevTools();
    if (input.type === "keyDown" && !isMac && input.control && input.key.toLowerCase() === "r") win.webContents.reload();
  });
  win.on("close", (e) => {
    // macOS: closing the window hides it, the app stays in the Dock (standard behaviour)
    if (isMac && !quitting) { e.preventDefault(); win.hide(); return; }
    // Windows / Linux: the window goes to the notification area (unless turned off in preferences).
    // Without a visible icon (some Linux desktops), starting pticha again shows the window.
    if (!quitting && closeToTray()) { e.preventDefault(); win.hide(); hiddenNotice(); return; }
    // Windows / Linux: closing the window quits the app → save the sync cache first
    // (otherwise everything was resynced at the next start: the window was already destroyed at "before-quit")
    if (flushState !== "done") { e.preventDefault(); flushUi(() => win.close()); }
  });
}

// Every web page of pticha (main window, quick-reply window, developer tools…): no new window, no embedded page,
// no navigation outside the interface, whatever the window
const allowedPage = (url) => isTrustedFrameUrl(url) || String(url).startsWith("devtools://");
app.on("web-contents-created", (_e, wc) => {
  wc.on("will-attach-webview", (e) => e.preventDefault());
  wc.on("will-navigate", (e, url) => { if (!allowedPage(url)) e.preventDefault(); });
  wc.on("will-redirect", (e, url) => { if (!allowedPage(url)) e.preventDefault(); });
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
});

app.on("second-instance", showWindow);   // starting pticha again shows the window (even when in the notification area)

app.whenReady().then(() => {
  if (process.platform === "win32") app.setAppUserModelId("io.github.piquebou.pticha");
  const root = path.join(__dirname, "renderer");
  protocol.handle("app", (req) => {
    const file = resolveAppPath(root, req.url);
    if (!file) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Permissions: only what pticha needs (notifications, clipboard, video full screen); the microphone only for
  // a voice message recording the user has just started (see "mic-arm"), never the camera or the screen
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (permission === "media") {
      const ok = isAudioOnlyRequest(permission, details) && !!win && wc === win.webContents && Date.now() < micArmedUntil;
      micArmedUntil = 0;                                        // one request per recording
      return cb(ok);
    }
    cb(isAllowedPermission(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => isAllowedPermission(permission));

  // Internal messages are only accepted when they come from the pticha window
  // (URL.origin is "null" for a custom protocol: so we compare the exact prefix)
  // Only the main window: the quick-reply window, also served from app://local, has its own channels (below)
  const trusted = (e) => isTrustedFrameUrl(e.senderFrame?.url) && e.senderFrame === e.sender.mainFrame && !!win && e.sender === win.webContents;
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!trusted(e)) throw new Error("origin refused"); return fn(e, ...a); });
  const on = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (trusted(e)) fn(e, ...a); });

  on("unread", (_e, count) => {
    count = clampBadge(count);
    if (process.platform === "darwin") app.dock.setBadge(count ? String(count) : "");
    else app.setBadgeCount(count);
    setTrayUnread(count);
    if (count && win && !win.isFocused()) {
      if (isMac) app.dock.bounce("informational");
      else win.flashFrame(true);
    }
  });
  // Authentication return on a local address (RFC 8252) — used by native OIDC and SSO.
  // 1) loopback-start: opens a 127.0.0.1 server on a free port and returns the return address
  // 2) open-external : opens the identity provider page in the system browser
  // 3) loopback-wait : waits for the redirect and returns its parameters (code, state, loginToken…)
  let loop = null;
  const closeLoop = (result) => {
    if (!loop) return;
    const l = loop; loop = null;
    clearTimeout(l.timer);
    l.server.close();
    l.resolve(result);
  };
  handle("loopback-start", (_e, pathname) => new Promise((resolve, reject) => {
    if (!isValidLoopbackPath(pathname)) return reject(new Error("path refused"));
    closeLoop(null);
    let waitResolve;
    const waitPromise = new Promise((r) => (waitResolve = r));
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, "http://127.0.0.1");
      if (u.pathname !== pathname) { res.writeHead(404); return res.end(); }
      const params = Object.fromEntries(u.searchParams);
      const ok = !params.error && (params.code || params.loginToken);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "Referrer-Policy": "no-referrer" });
      res.end(`<!doctype html><meta charset="utf-8"><title>pticha</title><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;color:#30323c"><div style="text-align:center"><h2>${mainText(uiLang, ok ? "authOk" : "authFail")}</h2><p>${mainText(uiLang, "authBack")}</p></div>`);
      closeLoop(params);
      if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      loop = { server, resolve: waitResolve, wait: waitPromise, timer: setTimeout(() => closeLoop(null), 15 * 60 * 1000) };
      resolve(`http://127.0.0.1:${server.address().port}${pathname}`);
    });
  }));
  handle("loopback-wait", () => (loop ? loop.wait : null));
  on("loopback-cancel", () => closeLoop(null));
  handle("open-external", (_e, url) => {
    if (!isExternalUrl(url)) throw new Error("URL refused");
    return shell.openExternal(url);
  });
  // Local encryption key (media cache, Matrix key database): 256 random bits,
  // stored encrypted by the operating system (DPAPI / macOS Keychain / Linux secret service).
  // If the system provides no real protection, no key is given: the disk cache is disabled.
  handle("local-key", (_e, name) => {
    if (!isValidKeyName(name)) throw new Error("invalid key name");
    if (!safeStorage.isEncryptionAvailable()) return null;
    if (process.platform === "linux" && safeStorage.getSelectedStorageBackend?.() === "basic_text") return null;
    const file = path.join(app.getPath("userData"), name + ".key");
    try {
      if (fs.existsSync(file)) return safeStorage.decryptString(fs.readFileSync(file));
      const key = crypto.randomBytes(32).toString("base64");
      fs.writeFileSync(file, safeStorage.encryptString(key), { mode: 0o600 });
      return key;
    } catch (e) {
      console.error("local key", e);
      return null;
    }
  });
  on("focus", showWindow);

  // ----- Notifications with a reply -----
  // macOS: native notification with a reply field. Windows / Linux (option): pticha's quick-reply window.
  // The texts come from the main window and are shown as plain text; replies go back to it, which sends them.
  const toMain = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
  const shown = new Map();                                // native notifications kept alive until closed
  on("notify", (_e, raw) => {
    const d = cleanNotification(raw);
    if (!d) return;
    if (d.mode === "popup" && !isMac) return showPopup(d);
    const n = new Notification({ title: d.title, body: d.body, silent: true, hasReply: isMac && d.canReply, replyPlaceholder: d.labels.reply || undefined });
    shown.set(d.id, n);
    n.on("click", () => { showWindow(); toMain("notification-click", d.id); });
    n.on("reply", (_ev, text) => { const r = cleanReply(text); if (r) toMain("notification-reply", { id: d.id, text: r }); });
    n.on("close", () => shown.delete(d.id));
    n.show();
  });
  // channels of the quick-reply window only
  const fromPopup = (ch, fn) => ipcMain.on(ch, (e, ...a) => { if (popup && !popup.isDestroyed() && e.sender === popup.webContents && e.senderFrame === e.sender.mainFrame) fn(...a); });
  fromPopup("popup-reply", (id, text) => { const r = cleanReply(text); if (typeof id === "string" && r) toMain("notification-reply", { id, text: r }); });
  fromPopup("popup-open", (id) => { if (typeof id === "string") { showWindow(); toMain("notification-click", id); } });
  fromPopup("popup-read", (id) => { if (typeof id === "string") toMain("notification-read", id); });
  fromPopup("popup-size", (height) => {
    if (!popup || popup.isDestroyed()) return;
    if (!(height > 0)) { popup.hide(); return; }                 // no more card
    popup.setBounds(popupBounds(screen.getPrimaryDisplay().workArea, height));
    if (!popup.isVisible()) popup.showInactive();                 // never steals the focus
  });
  handle("app-version", () => app.getVersion());
  // "What's new" → complete list of changes, at a fixed address (no parameter from the window)
  handle("open-changelog", () => shell.openExternal(CHANGELOG_URL));
  // Voice message: the window asks for the microphone right after the user starts a recording
  handle("mic-arm", () => { micArmedUntil = Date.now() + 10000; return true; });
  // New version: the latest release number is read on GitHub (nothing is downloaded or installed);
  // the window shows a notice with a link to the release page.
  // Administrator policies (registry on Windows, policy file on macOS / Linux, environment variable), read at start-up
  const policies = readPolicies({ platform: process.platform, env: process.env,
    // full path of the system's reg.exe: a "reg.exe" in the current folder or the PATH is never run
    regQuery: (key, value) => require("child_process").execFileSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe"), ["query", key, "/v", value], { encoding: "utf8", windowsHide: true, timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }),
    readFile: (p) => fs.readFileSync(p, "utf8") });
  handle("policies", () => policies);
  handle("check-update", async () => {
    if (policies.updateCheck === false) return null;               // turned off by the administrator: GitHub is not contacted
    try {
      const r = await net.fetch("https://api.github.com/repos/Piquebou/Pticha/releases/latest",
        { headers: { Accept: "application/vnd.github+json", "User-Agent": "pticha" }, cache: "no-store" });
      return r.ok ? newerRelease(await r.json(), app.getVersion(), process.platform) : null;
    } catch { return null; }
  });
  on("set-language", (_e, l) => {
    if (!isValidLanguage(l) || l === uiLang) return;
    uiLang = l;
    try { fs.writeFileSync(langFile(), l); } catch {}
    tray?.setContextMenu(trayMenu());
    buildMenu();
  });
  handle("get-autostart", () => { try { return getAutostart(); } catch { return false; } });
  handle("set-autostart", (_e, enabled) => {
    if (typeof enabled !== "boolean") throw new Error("invalid value");
    setAutostart(enabled);
    return getAutostart();
  });
  on("set-close-to-tray", (_e, enabled) => {
    if (typeof enabled !== "boolean") return;
    try { fs.writeFileSync(closeToTrayFile(), enabled ? "1" : "0"); } catch {}
  });
  on("set-theme", (_e, mode) => {
    if (!isValidThemeMode(mode)) return;
    nativeTheme.themeSource = mode;
    win?.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#1e2227" : "#e4e6ea");
    try { fs.writeFileSync(themeFile(), mode); } catch {}
  });

  buildMenu();
  app.setAboutPanelOptions({ applicationName: APP_NAME, applicationVersion: app.getVersion() });
  try { refreshAutostart(); } catch (e) { console.error("automatic start", e); }
  try { createTray(); } catch (e) { console.error("notification area unavailable", e); }
  createWindow();
});

app.on("activate", showWindow);
// On exit: let the interface save its sync cache and drafts (2 s at most),
// whether quitting from the menu / Cmd+Q (before-quit) or by closing the window (close)
let flushState = "";          // "" | "pending" | "done"
function flushUi(then) {
  if (flushState === "done" || !win || win.isDestroyed()) { flushState = "done"; return then(); }
  if (flushState === "pending") return;
  flushState = "pending";
  const finish = () => { clearTimeout(t); ipcMain.removeListener("flushed", done); flushState = "done"; then(); };
  // only the main window can say it has finished saving
  const done = (e) => { if (!!win && e?.sender === win.webContents && e.senderFrame === e.sender.mainFrame) finish(); };
  const t = setTimeout(finish, 2000);
  ipcMain.on("flushed", done);
  win.webContents.send("flush");
}
app.on("before-quit", (e) => {
  quitting = true;
  if (flushState === "done" || !win || win.isDestroyed()) return;
  e.preventDefault();
  flushUi(() => app.quit());
});
app.on("window-all-closed", () => { if (!isMac) app.quit(); });
