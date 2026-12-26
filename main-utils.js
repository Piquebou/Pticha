// Main-process security checks (pure functions, unit-tested)
const path = require("path");

/** Path of the file requested through app://local/…, or null when it leaves the interface folder. */
function resolveAppPath(root, requestUrl) {
  let u;
  try { u = new URL(requestUrl); } catch { return null; }
  if (u.protocol !== "app:" || u.host !== "local") return null;
  let decoded;
  try { decoded = decodeURIComponent(u.pathname); } catch { return null; }
  if (decoded.includes("\0")) return null;
  const file = path.normalize(path.join(root, decoded));
  // Trailing separator required: "renderer-other/…" must not pass for "renderer/…"
  // (and a file, not the root folder itself)
  return file.startsWith(root + path.sep) && file.length > root.length + 1 && !file.endsWith(path.sep) ? file : null;
}

/** Internal message sent by the application window? (URL.origin is "null" for app://) */
const isTrustedFrameUrl = (url) => typeof url === "string" && url.startsWith("app://local/");

/** Authentication return path on 127.0.0.1 (restricted characters and length). */
const isValidLoopbackPath = (p) => typeof p === "string" && /^\/[a-z0-9/-]{1,80}$/.test(p) && !p.includes("//");

/** Only web addresses are opened in the system browser. */
const isExternalUrl = (url) => typeof url === "string" && /^https?:\/\/[^\s]+$/i.test(url);

/** Name of a local key protected by the operating system. */
const isValidKeyName = (name) => typeof name === "string" && /^[a-z-]{1,40}$/.test(name);

const THEME_MODES = ["light", "dark", "system"];
const isValidThemeMode = (m) => THEME_MODES.includes(m);

/** Permissions granted to the interface; everything else (camera, microphone, geolocation…) is refused. */
const ALLOWED_PERMISSIONS = new Set(["notifications", "clipboard-sanitized-write", "fullscreen"]);
const isAllowedPermission = (p) => ALLOWED_PERMISSIONS.has(p);
/** Microphone request for a voice message: sound only (never the camera or the screen). */
const isAudioOnlyRequest = (permission, details) => permission === "media" && Array.isArray(details?.mediaTypes)
  && details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === "audio");

/** Unread count shown on the icon (bounded). */
const clampBadge = (n) => Math.max(0, Math.min(99999, Math.floor(Number(n) || 0)));

/**
 * Start with the computer on Linux: "autostart" entry (freedesktop specification).
 * The executable path is quoted according to the "Exec" specification (quotes; \, ", `, $ escaped):
 * a path containing special characters cannot add a command.
 */
function desktopExecQuote(arg) {
  // 1) quoted argument ("Exec" rule); 2) backslashes doubled (general rule for "string" values)
  const quoted = '"' + String(arg).replace(/["`$\\]/g, (c) => "\\" + c) + '"';
  return quoted.replace(/\\/g, "\\\\");
}
function autostartDesktopEntry(execPath) {
  if (typeof execPath !== "string" || !path.isAbsolute(execPath) || /[\r\n\0]/.test(execPath)) throw new Error("invalid executable path");
  return ["[Desktop Entry]", "Type=Application", "Name=pticha", "Comment=Matrix messaging",
    `Exec=${desktopExecQuote(execPath)} --hidden`, "Icon=pticha", "Terminal=false", "X-GNOME-Autostart-enabled=true", ""].join("\n");
}

/** Main-process texts (tray menu, notification) in the interface language. */
// Main-process texts (tray menu, notification, sign-in return page, macOS menu). English here; translations in
// locales/main.json. A value may be { one, other } (plural, {0} = count).
const MAIN_TEXTS = {
  en: { open: "Open pticha", quit: "Quit", unread: { one: "{0} unread", other: "{0} unread" }, activeTitle: "pticha is still running",
    activeTray: "pticha keeps receiving your messages in the notification area. Right-click its icon → Quit to close it.",
    activeNoTray: "pticha keeps receiving your messages in the background. Start pticha again to show its window.",
    authOk: "Signed in", authFail: "Sign-in interrupted", authBack: "You can close this tab and go back to pticha.",
    view: "View", about: "About pticha", hide: "Hide pticha", quitApp: "Quit pticha",
    undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all", copyLink: "Copy link address",
    copyImage: "Copy image", addToDictionary: "Add to dictionary" },
  ...require("./locales/main.json"),
};
const isValidLanguage = (l) => l === "en" || l === "fr" || l === "es" || l === "de" || l === "it" || l === "pt";

const APP_NAME = "pticha";
/**
 * Right-click menu (Electron offers none by default): entries for the clicked spot, as descriptors
 * { id, role?, word?, enabled? } or "-" (separator). Empty list = no menu (e.g. the interface shows its own).
 */
function contextMenuItems(p = {}) {
  const f = p.editFlags || {}, out = [];
  if (p.isEditable) {
    if (p.misspelledWord) {
      for (const word of (p.dictionarySuggestions || []).slice(0, 5)) out.push({ id: "suggest", word });
      out.push({ id: "addToDictionary", word: p.misspelledWord }, "-");
    }
    out.push({ id: "undo", role: "undo", enabled: !!f.canUndo }, { id: "redo", role: "redo", enabled: !!f.canRedo }, "-",
      { id: "cut", role: "cut", enabled: !!f.canCut }, { id: "copy", role: "copy", enabled: !!f.canCopy },
      { id: "paste", role: "paste", enabled: !!f.canPaste }, "-", { id: "selectAll", role: "selectAll", enabled: !!f.canSelectAll });
    return out;
  }
  if (String(p.selectionText || "").trim()) out.push({ id: "copy", role: "copy" });
  if (p.linkURL && (isExternalUrl(p.linkURL) || /^mailto:/i.test(p.linkURL))) out.push({ id: "copyLink" });
  if (p.mediaType === "image" && p.hasImageContents) out.push({ id: "copyImage" });
  return out;
}
const mainText = (lang, key, ...a) => {
  const v = MAIN_TEXTS[isValidLanguage(lang) ? lang : "en"][key] ?? MAIN_TEXTS.en[key];
  const text = typeof v === "object" ? (Math.abs(a[0]) === 1 || ((lang === "fr" || lang === "pt") && Math.abs(a[0]) < 2) ? v.one : v.other) : v;
  return String(text).replace(/\{(\d+)\}/g, (m, i) => a[+i] ?? "");
};

// ----- Notifications with a reply (macOS natively, otherwise pticha's quick-reply window) -----
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
/**
 * Notification sent by the main window: { id, title, body, initial, canReply, mode: "native" | "popup", labels }.
 * Returns a cleaned copy, or null when invalid (the window's data is never trusted blindly).
 */
function cleanNotification(d) {
  if (!d || typeof d !== "object" || typeof d.id !== "string" || !/^[\w-]{1,64}$/.test(d.id)) return null;
  const labels = {};
  for (const k of ["reply", "send", "markRead", "open", "close"]) labels[k] = str(d.labels?.[k], 40);
  return { id: d.id, title: str(d.title, 200), body: str(d.body, 500), initial: str(d.initial, 2), color: /^#[0-9a-f]{6}$/i.test(d.color || "") ? d.color : "",
    canReply: d.canReply === true, mode: d.mode === "popup" ? "popup" : "native", labels };
}
/** Reply typed in a notification: trimmed text (4000 characters at most), or null. */
const cleanReply = (t) => (typeof t === "string" && t.trim() ? t.trim().slice(0, 4000) : null);
/** Quick-reply window: bottom right of the screen's work area (above the taskbar). */
function popupBounds(workArea, height, width = 380, margin = 12) {
  const known = workArea.width > width && workArea.height > 120;          // unknown screen (e.g. no display): content height kept
  const h = Math.max(60, Math.min(Math.round(height) || 0, known ? workArea.height - 2 * margin : 2000));
  if (!known) return { x: workArea.x, y: workArea.y, width, height: h };
  return { x: workArea.x + workArea.width - width - margin, y: workArea.y + workArea.height - h - margin, width, height: h };
}

// ----- New version notice -----
const RELEASES_URL = "https://github.com/Piquebou/Pticha/releases/";
/** Complete list of changes (opened from "What's new"). */
const CHANGELOG_URL = "https://github.com/Piquebou/Pticha/blob/main/CHANGELOG.md";
/** "1.2.3" → [1, 2, 3], or null (pre-releases and anything else are ignored). */
const parseVersion = (v) => { const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(String(v || "")); return m ? m.slice(1).map(Number) : null; };
/** Is version a newer than version b? */
function isNewerVersion(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** Installer of each system in a release (a release can be published before its macOS files). */
const PLATFORM_FILES = { win32: /-setup\.exe$/, darwin: /\.dmg$/, linux: /\.(deb|rpm|AppImage|tar\.gz)$/ };
/**
 * Latest release given by the GitHub API, checked: { version, url } when it is newer than the running version
 * and, when the system is given, has an installer for it; otherwise null.
 * Only a page of the project's releases can be opened (never a file to run).
 */
function newerRelease(release, current, platform = null) {
  if (!release || typeof release !== "object" || release.draft || release.prerelease) return null;
  const version = String(release.tag_name || "").replace(/^v/, "");
  if (!parseVersion(version) || !isNewerVersion(version, current)) return null;
  if (platform) {
    const file = PLATFORM_FILES[platform];
    if (!file || !Array.isArray(release.assets) || !release.assets.some((a) => file.test(String(a?.name || "")))) return null;
  }
  const url = RELEASES_URL + "tag/v" + version;
  return { version, url };
}

// ----- Administrator policies (fleet deployment) -----
/** Where the policies are read: Windows registry key (as Group Policy), JSON file on macOS and Linux. */
const POLICY_REG_KEY = "HKLM\\SOFTWARE\\Policies\\pticha";
const policyFile = (platform) => (platform === "darwin" ? "/Library/Application Support/pticha/policies.json" : platform === "linux" ? "/etc/pticha/policies.json" : null);
const isOff = (v) => v === false || v === 0 || /^(0|false|no|off)$/i.test(String(v ?? "").trim());
/**
 * Policies set by an administrator, from the environment variable, the registry (Windows) or the policy file:
 * { updateCheck: false } when the new version notice is turned off, {} otherwise. Unreadable sources are ignored.
 * regQuery(key, value) → output of "reg query", readFile(path) → text.
 */
function readPolicies({ platform, env = {}, regQuery = () => "", readFile = () => null }) {
  const out = {};
  if (env.pticha_update_check !== undefined && isOff(env.pticha_update_check)) out.updateCheck = false;
  if (platform === "win32") {
    let txt = "";
    try { txt = String(regQuery(POLICY_REG_KEY, "UpdateCheck") || ""); } catch {}
    const m = /UpdateCheck\s+REG_(?:DWORD|SZ)\s+(\S+)/i.exec(txt);
    if (m && isOff(/^0x/i.test(m[1]) ? parseInt(m[1], 16) : m[1])) out.updateCheck = false;
  } else if (policyFile(platform)) {
    try {
      const j = JSON.parse(readFile(policyFile(platform)) || "null");
      if (j && typeof j === "object" && "updateCheck" in j && isOff(j.updateCheck)) out.updateCheck = false;
    } catch {}
  }
  return out;
}

module.exports = { CHANGELOG_URL, readPolicies, POLICY_REG_KEY, policyFile, isAudioOnlyRequest, isNewerVersion, newerRelease, RELEASES_URL, cleanNotification, cleanReply, popupBounds, contextMenuItems, APP_NAME, mainText, isValidLanguage, autostartDesktopEntry, desktopExecQuote, resolveAppPath, isTrustedFrameUrl, isValidLoopbackPath, isExternalUrl, isValidKeyName, isValidThemeMode, isAllowedPermission, clampBadge, ALLOWED_PERMISSIONS };
