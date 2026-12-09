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
  return ["[Desktop Entry]", "Type=Application", "Name=Pticha", "Comment=Matrix messaging",
    `Exec=${desktopExecQuote(execPath)} --hidden`, "Icon=pticha", "Terminal=false", "X-GNOME-Autostart-enabled=true", ""].join("\n");
}

/** Main-process texts (tray menu, notification) in the interface language. */
// Main-process texts (tray menu, notification, sign-in return page, macOS menu). English here; translations in
// locales/main.json. A value may be { one, other } (plural, {0} = count).
const MAIN_TEXTS = {
  en: { open: "Open Pticha", quit: "Quit", unread: { one: "{0} unread", other: "{0} unread" }, activeTitle: "Pticha is still running",
    activeTray: "Pticha keeps receiving your messages in the notification area. Right-click its icon → Quit to close it.",
    activeNoTray: "Pticha keeps receiving your messages in the background. Start Pticha again to show its window.",
    authOk: "Signed in", authFail: "Sign-in interrupted", authBack: "You can close this tab and go back to Pticha.",
    view: "View", about: "About Pticha", hide: "Hide Pticha", quitApp: "Quit Pticha",
    undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all", copyLink: "Copy link address",
    copyImage: "Copy image", addToDictionary: "Add to dictionary" },
  ...require("./locales/main.json"),
};
const isValidLanguage = (l) => l === "en" || l === "fr" || l === "es";

const APP_NAME = "Pticha";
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
  const text = typeof v === "object" ? (Math.abs(a[0]) === 1 || (lang === "fr" && Math.abs(a[0]) < 2) ? v.one : v.other) : v;
  return String(text).replace(/\{(\d+)\}/g, (m, i) => a[+i] ?? "");
};

module.exports = { contextMenuItems, APP_NAME, mainText, isValidLanguage, autostartDesktopEntry, desktopExecQuote, resolveAppPath, isTrustedFrameUrl, isValidLoopbackPath, isExternalUrl, isValidKeyName, isValidThemeMode, isAllowedPermission, clampBadge, ALLOWED_PERMISSIONS };
