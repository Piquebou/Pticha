// Themes: light (default), dark, automatic (follows the system);
// background colours customisable per area + accent colour.
// The setting is saved in the Matrix profile (account data) and follows the user across devices;
// a local copy applies it right at start-up, before signing in.
import { t as T, locale } from "./i18n.js";

export const THEME_EVENT = "io.github.piquebou.pticha.theme";
export const ZONES = [
  // key, label, CSS variable, element receiving the adapted text colours
  ["nav", T("Navigation bar"), "--bg-nav", ".navbar"],
  ["sidebar", T("Conversation list"), "--bg-sidebar", ".sidebar"],
  ["main", T("Conversation area"), "--bg-main", "#main"],
  ["panel", T("Right panel"), "--bg-panel", "#contextbar"],
];
export const DEFAULT_THEME = { mode: "light", colors: {}, accent: "" };

const CONTRAST_VARS = ["--text", "--text-strong", "--text-muted", "--text-faint", "--bg-hover", "--bg-selected", "--line-soft", "--g-250",
  "--bg-soft", "--bg-input", "--bg-elevated", "--line", "--line-strong", "--g-200"];
const isHex = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
const mq = window.matchMedia("(prefers-color-scheme: dark)");
let current = load();
let onChange = null;

function load() {
  try { return normalize(JSON.parse(localStorage.getItem("pticha.theme") || "{}")); } catch { return normalize({}); }
}
export function normalize(t) {
  t = t && typeof t === "object" ? t : {};
  const colors = {};
  for (const [k] of ZONES) if (isHex(t.colors?.[k])) colors[k] = t.colors[k].toLowerCase();
  return { mode: ["light", "dark", "system"].includes(t.mode) ? t.mode : "light", colors, accent: isHex(t.accent) ? t.accent.toLowerCase() : "" };
}
export const getTheme = () => structuredClone(current);
export const effectiveMode = (t = current) => (t.mode === "system" ? (mq.matches ? "dark" : "light") : t.mode);
export const sameTheme = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const rgba = (hex, a) => `rgba(${rgb(hex).join(",")},${a})`;
function shade(hex, amount) {
  return "#" + rgb(hex).map((v) => Math.max(0, Math.min(255, Math.round(v + (amount < 0 ? v : 255 - v) * amount))).toString(16).padStart(2, "0")).join("");
}

/** Text and hover colours adapted to a given background (guaranteed readability). */
// (fields, blocks, floating bars and borders of the area follow as well, to stay consistent with the text)
function contrastVars(bg) {
  const dark = luminance(bg) < 0.22;
  return dark
    ? { "--text": "#e6e8eb", "--text-strong": "#ffffff", "--text-muted": "rgba(255,255,255,.68)", "--text-faint": "rgba(255,255,255,.5)",
        "--bg-hover": "rgba(255,255,255,.08)", "--bg-selected": "rgba(255,255,255,.16)", "--line-soft": "rgba(255,255,255,.1)", "--g-250": "rgba(255,255,255,.12)",
        "--bg-soft": "rgba(255,255,255,.06)", "--bg-input": shade(bg, 0.08), "--bg-elevated": shade(bg, 0.12), "--line": "rgba(255,255,255,.2)", "--line-strong": "rgba(255,255,255,.35)", "--g-200": "rgba(255,255,255,.1)" }
    : { "--text": "#30323c", "--text-strong": "#1f2229", "--text-muted": "#5c636b", "--text-faint": "#868c93",
        "--bg-hover": "rgba(0,0,0,.05)", "--bg-selected": "rgba(0,0,0,.1)", "--line-soft": "rgba(0,0,0,.08)", "--g-250": "rgba(0,0,0,.1)",
        "--bg-soft": "rgba(0,0,0,.035)", "--bg-input": "#ffffff", "--bg-elevated": "#ffffff", "--line": "rgba(0,0,0,.2)", "--line-strong": "rgba(0,0,0,.35)", "--g-200": "rgba(0,0,0,.07)" };
}

export function applyTheme(t = current, { silent = false } = {}) {
  current = normalize(t);
  localStorage.setItem("pticha.theme", JSON.stringify(current));
  const root = document.documentElement;
  root.dataset.theme = effectiveMode(current);
  window.desktop?.setTheme?.(current.mode);
  for (const [key, , varName, selector] of ZONES) {
    const node = document.querySelector(selector);
    root.style.removeProperty(varName);
    if (node) CONTRAST_VARS.forEach((v) => node.style.removeProperty(v));
    const col = current.colors[key];
    if (!col) continue;
    root.style.setProperty(varName, col);
    if (key === "sidebar" && !current.colors.nav) root.style.setProperty("--bg-nav", col);
    if (node) for (const [v, val] of Object.entries(contrastVars(col))) node.style.setProperty(v, val);
    if (key === "sidebar" && !current.colors.nav) {
      const nav = document.querySelector(".navbar");
      if (nav) for (const [v, val] of Object.entries(contrastVars(col))) nav.style.setProperty(v, val);
    }
  }
  const accentVars = ["--primary", "--primary-hover", "--primary-light", "--primary-lighter", "--primary-fill", "--primary-fill-hover", "--on-primary"];
  accentVars.forEach((v) => root.style.removeProperty(v));
  if (current.accent) {
    root.style.setProperty("--primary", current.accent);
    root.style.setProperty("--primary-hover", shade(current.accent, -0.15));
    root.style.setProperty("--primary-light", rgba(current.accent, 0.14));
    root.style.setProperty("--primary-lighter", rgba(current.accent, 0.3));
    // filled buttons: the chosen colour, black or white text whichever is more readable (WCAG contrast)
    root.style.setProperty("--primary-fill", current.accent);
    root.style.setProperty("--primary-fill-hover", shade(current.accent, -0.15));
    root.style.setProperty("--on-primary", onColor(current.accent));
  }
  if (!silent) onChange?.(getTheme());
}

/** Called on every change made by the user (saved to the profile). */
export const onThemeChange = (fn) => { onChange = fn; };

/** Effective colour of a CSS variable, as #rrggbb (for colour pickers). */
export function cssColor(varName, scope = document.documentElement) {
  const raw = getComputedStyle(scope).getPropertyValue(varName).trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) return "#" + [...raw.slice(1)].map((c) => c + c).join("");
  const m = raw.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return "#" + m.slice(1, 4).map((v) => Math.min(255, +v).toString(16).padStart(2, "0")).join("");
  // Other notations (colour names…): converted by the rendering engine when available
  const ctx = document.createElement("canvas").getContext?.("2d");
  if (!ctx) return "#ffffff";
  ctx.fillStyle = "#000000";
  ctx.fillStyle = raw || "#000000";
  return /^#[0-9a-f]{6}$/i.test(ctx.fillStyle) ? ctx.fillStyle : "#ffffff";
}

mq.addEventListener("change", () => { if (current.mode === "system") applyTheme(current, { silent: true }); });
applyTheme(current, { silent: true });

/** Button text on a colour: white when it reaches 4.5:1 (WCAG AA), otherwise the more readable of the two. */
export function onColor(hex) {
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const white = 1.05 / (L + 0.05), black = (L + 0.05) / 0.05;
  return white >= 4.5 || white >= black ? "#ffffff" : "#000000";   // white as soon as it is readable enough (convention)
}
