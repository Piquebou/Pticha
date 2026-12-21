// DOM helpers, dialogs, menus, notifications
import { t as T, locale } from "./i18n.js";
import { icon, hydrateIcons } from "./icons.js";

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    // CSS variables ("--acc") need setProperty: Object.assign ignores them silently
    else if (k === "style" && typeof v === "object") for (const [p, val] of Object.entries(v)) { if (p.startsWith("--")) e.style.setProperty(p, val); else e.style[p] = val; }
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "icon") e.insertAdjacentHTML("afterbegin", icon(v, attrs.iconSize || 20));
    else if (k === "iconSize") continue;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}

/**
 * Updates a container's children to match `nodes`, moving only
 * what changed (instead of detaching/re-attaching everything, which forces a full layout recalculation).
 */
export function reconcile(container, nodes) {
  let cur = container.firstChild;
  for (const n of nodes) {
    if (n === cur) { cur = cur.nextSibling; continue; }
    container.insertBefore(n, cur);
  }
  while (cur) { const next = cur.nextSibling; cur.remove(); cur = next; }
}

export const esc =(s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function toast(msg, kind = "", action = null, ms = 4000) {
  const t = el("div", { class: "toast " + (kind === true ? "err" : kind), role: kind === true ? "alert" : null }, el("span", {}, msg));
  if (action) t.append(el("button", { class: "btn secondary", onclick: () => { action[1](); t.remove(); } }, action[0]));
  $("#toasts").append(t);
  setTimeout(() => t.remove(), action ? 12000 : ms);
  return t;
}

// ----- dates -----
export const fmtTime = (ts) => new Date(ts).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
export function fmtDay(ts) {
  const d = new Date(ts), now = new Date();
  const y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return T("Today");
  if (d.toDateString() === y.toDateString()) return T("Yesterday");
  return d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
export function fmtShort(ts) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(ts);
  const y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return T("Yesterday");
  if (now - d < 6 * 864e5) return d.toLocaleDateString(locale(), { weekday: "short" });
  return d.toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" });
}
export function fmtAgo(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return T("just now");
  if (s < 3600) return T("{0} min ago", Math.floor(s / 60));
  if (s < 86400) return T("{0} h ago", Math.floor(s / 3600));
  return T("on {0}", new Date(ts).toLocaleDateString(locale()));
}
export function fmtSize(n) {
  if (!n) return "";
  const u = [T("B"), T("KB"), T("MB"), T("GB")];
  let i = 0;
  while (n >= 1024 && i < 3) { n /= 1024; i++; }
  // decimal separator of the interface language ("1,5 MB" in French, Spanish, German, Italian, Portuguese)
  const sep = (1.5).toLocaleString(locale()).charAt(1);
  return n.toFixed(i ? 1 : 0).replace(".", sep === "," ? "," : ".") + " " + u[i];
}

// ----- avatar colours -----
const PALETTE = ["#cc1514", "#da8816", "#a79634", "#158d65", "#1143ca", "#8c209a", "#164198", "#146959", "#b41312", "#b67112", "#691873", "#105648", "#052667", "#961918"];
export function colorFor(id) {
  let h = 0;
  for (const c of id || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export function initials(name) {
  const n = (name || "?").replace(/^[@#!+]/, "").trim();
  return [...n][0] || "?";
}

// ----- context menus -----
export function showMenu(x, y, items, opts = {}) {
  const m = $("#ctxmenu");
  m.innerHTML = "";
  m.dataset.kind = opts.kind || "";
  for (const it of items) {
    if (!it) continue;
    if (it === "-") { m.append(el("hr")); continue; }
    if (it.title) { m.append(el("div", { class: "menu-title" }, it.title)); continue; }
    if (it.node) { m.append(it.node); continue; }
    const b = el("button", { class: it.danger ? "danger" : "", role: it.checked !== undefined ? "menuitemradio" : "menuitem", "aria-checked": it.checked !== undefined ? String(!!it.checked) : null,
      tabindex: "-1", onmousedown: (e) => e.preventDefault(), onclick: () => { hideMenu(); it.action(); } });
    if (it.icon) b.insertAdjacentHTML("beforeend", icon(it.icon, 18));
    if (it.prefix) b.append(it.prefix);
    b.append(el("span", {}, it.label));
    if (it.checked) b.insertAdjacentHTML("beforeend", `<span class="check-mark">${icon("check", 16)}</span>`);
    m.append(b);
  }
  m.classList.remove("hidden");
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 8)) + "px";
  const top = opts.above ? y - r.height - 4 : y;
  m.style.top = Math.max(4, Math.min(top, innerHeight - r.height - 8)) + "px";
  if (opts.onClose) m._onClose = opts.onClose;
  // Keyboard: focus on the first item, arrows / Home / End, Esc or Tab to close (focus given back)
  m._returnFocus = document.activeElement;
  m.querySelector("button")?.focus({ preventScroll: true });
}
document.addEventListener("keydown", (e) => {
  const m = document.querySelector("#ctxmenu");
  if (!m || m.classList.contains("hidden") || !m.contains(document.activeElement)) return;
  const items = [...m.querySelectorAll("button")];
  const i = items.indexOf(document.activeElement);
  const go = (j) => { e.preventDefault(); items[(j + items.length) % items.length]?.focus(); };
  if (e.key === "ArrowDown") go(i + 1);
  else if (e.key === "ArrowUp") go(i - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(items.length - 1);
  else if (e.key === "Tab" || e.key === "Escape") { e.preventDefault(); hideMenu(); }
});
export function hideMenu() {
  const m = $("#ctxmenu");
  if (m.classList.contains("hidden")) return;
  const back = m._returnFocus;
  m._returnFocus = null;
  if (back && m.contains(document.activeElement)) setTimeout(() => back.isConnected && back.focus?.({ preventScroll: true }), 0);
  m.classList.add("hidden");
  m.dataset.kind = "";
  if (m._onClose) { const f = m._onClose; m._onClose = null; f(); }
}
export const menuAt = (anchor, items, opts = {}) => {
  const r = anchor.getBoundingClientRect();
  showMenu(opts.alignRight ? r.right - 240 : r.left, r.bottom + 4, items, opts);
};

// ----- dialogs -----
export const KEEP = Symbol("keep");
export function modal(title, body, buttons, opts = {}) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const close = (v) => { bg.remove(); resolve(v); if (opener?.isConnected) opener.focus?.({ preventScroll: true }); };
    const titleId = "dlg-" + Math.random().toString(36).slice(2, 9);
    const footer = el("footer");
    for (const b of buttons) {
      if (!b) continue;
      const [label, cls, val] = b;
      footer.append(el("button", { class: "btn " + cls, onclick: async () => { const v = typeof val === "function" ? await val() : val; if (v !== KEEP) close(v); } }, label));
    }
    const m = el("div", { class: "modal" + (opts.wide ? " wide" : ""), role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
      el("header", {}, el("h2", { id: titleId, class: "modal-title" }, title), opts.noClose ? null : el("button", { class: "tb-btn", icon: "close", title: T("Close"), onclick: () => close(null) })),
      el("div", { class: "mb" }, body),
      buttons.length ? footer : null);
    const bg = el("div", { class: "modal-bg", onmousedown: (e) => { if (e.target === bg && !opts.noClose) close(null); } }, m);
    m.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !opts.noClose) { e.stopPropagation(); close(null); }
      // focus stays inside the dialog (Tab / Shift+Tab wrap around)
      if (e.key === "Tab") {
        const f = [...m.querySelectorAll("button, input, select, textarea, [tabindex]:not([tabindex='-1']), a[href]")].filter((n) => !n.disabled && n.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
      if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox") { e.preventDefault(); footer.querySelector(".primary,.danger")?.click(); }
    });
    bg.close = close;
    $("#modal-root").append(bg);
    hydrateIcons(bg);
    // initial focus: first field, otherwise main button, otherwise first button (the keyboard stays in the dialog)
    // (unless the user already clicked or started typing in the dialog: do not steal the focus)
    setTimeout(() => {
      if (m.contains(document.activeElement)) return;
      (m.querySelector("input:not([type=checkbox]),textarea") || m.querySelector("footer .primary, footer .danger") || m.querySelector("button"))?.focus();
    }, 30);
    if (opts.onOpen) opts.onOpen(close, m);
  });
}
export const confirmModal = (title, text, okLabel = T("Confirm"), danger = false) =>
  modal(title, el("p", {}, text), [[T("Cancel"), "secondary", false], [okLabel, danger ? "danger" : "primary", true]]);
export const closeTopModal = () => $("#modal-root .modal-bg:last-child")?.close?.(null);

/** Positions a floating popover near an anchor. */
export function placeFloating(node, anchor, w, h) {
  const r = anchor.getBoundingClientRect();
  node.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
  node.style.top = (r.top > h + 12 ? r.top - h - 6 : Math.min(r.bottom + 6, innerHeight - h - 8)) + "px";
}

/** Short notification sound (synthesised, no external file). */
let audioCtx;
export function chime() {
  try {
    audioCtx ||= new AudioContext();
    const t = audioCtx.currentTime;
    for (const [f, d] of [[880, 0], [1318.5, 0.11]]) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + d);
      g.gain.linearRampToValueAtTime(0.12, t + d + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + d); o.stop(t + d + 0.4);
    }
  } catch {}
}
