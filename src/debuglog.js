// Live debug log: recent application events kept in memory (never written to disk), shown in debug mode.
// Secrets are masked before storage (access and refresh tokens, passwords); message contents are never logged.

const MAX = 1000;
const entries = [];
const listeners = new Set();

const SECRET_PATTERNS = [
  [/\b(syt|syr|mat|mct|mar|mcr|ghp|github_pat)_[A-Za-z0-9_\-.]{8,}/g, "$1_[hidden]"],
  [/(Bearer\s+)[A-Za-z0-9_\-.~+/=]{8,}/gi, "$1[hidden]"],
  [/((?:access|refresh|id)_token|password|passphrase|new_password|recovery_key|secret)(["']?\s*[:=]\s*["']?)[^"'\s,&}]+/gi, "$1$2[hidden]"],
  [/(loginToken|code|state)=([^&\s"']+)/g, "$1=[hidden]"],
];

/** Masks the secrets of a text. */
export function redact(text) {
  let s = String(text);
  for (const [re, by] of SECRET_PATTERNS) s = s.replace(re, by);
  return s;
}

function describe(v) {
  if (v instanceof Error) return `${v.name}: ${v.message}` + (v.errcode ? ` (${v.errcode})` : "") + (v.stack ? "\n" + v.stack.split("\n").slice(1, 4).join("\n") : "");
  if (typeof v === "string") return v;
  try { return JSON.stringify(v); } catch { return String(v); }
}

/** Adds an entry: level "info" | "warn" | "error"; source: "sync", "send", "crypto", "app"… */
export function log(level, source, ...parts) {
  const e = { ts: Date.now(), level, source, text: redact(parts.map(describe).join(" ")).slice(0, 4000) };
  entries.push(e);
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  for (const fn of listeners) { try { fn(e); } catch {} }
  return e;
}

export const getEntries = () => entries.slice();
export function clear() { entries.length = 0; }
/** Live updates; returns the function that stops them. */
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Text export: one line per entry. */
export function exportText(list = entries, header = "") {
  const line = (e) => `${new Date(e.ts).toISOString()} ${e.level.toUpperCase().padEnd(5)} [${e.source}] ${e.text}`;
  return (header ? header + "\n\n" : "") + list.map(line).join("\n") + "\n";
}

/** Captures console warnings / errors and uncaught errors of the page. */
export function captureConsole(target = globalThis) {
  if (target.__ptichaLogCaptured) return;
  target.__ptichaLogCaptured = true;
  for (const level of ["warn", "error"]) {
    const orig = target.console[level].bind(target.console);
    target.console[level] = (...a) => { log(level, "app", ...a); orig(...a); };
  }
  target.addEventListener?.("error", (e) => log("error", "app", e.error || e.message));
  target.addEventListener?.("unhandledrejection", (e) => log("error", "app", "Unhandled rejection:", e.reason));
}
