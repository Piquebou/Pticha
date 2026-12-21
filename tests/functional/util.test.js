import { describe, it, expect, beforeEach, vi } from "vitest";
import { $, $$, el, reconcile, esc, toast, fmtTime, fmtDay, fmtShort, fmtAgo, fmtSize, colorFor, initials, showMenu, hideMenu, menuAt, modal, KEEP, confirmModal, closeTopModal, placeFloating, chime } from "../../src/util.js";

beforeEach(() => {
  document.body.innerHTML = '<div id="toasts"></div><div id="ctxmenu" class="hidden"></div><div id="modal-root"></div>';
});

describe("el — element construction", () => {
  it("attributes, classes, styles, events, children", () => {
    const click = vi.fn();
    const n = el("button", { class: "btn", title: "t", "aria-pressed": true, hidden: false, style: { color: "red" }, onclick: click }, "a", null, ["b", el("i", {}, "c")], 3);
    expect(n.className).toBe("btn");
    expect(n.getAttribute("title")).toBe("t");
    expect(n.getAttribute("aria-pressed")).toBe("");
    expect(n.hasAttribute("hidden")).toBe(false);
    expect(n.style.color).toBe("red");
    expect(n.textContent).toBe("abc3");
    n.click();
    expect(click).toHaveBeenCalledOnce();
  });
  it("text is inserted as text (no HTML)", () => {
    const n = el("div", {}, "<img src=x onerror=alert(1)>");
    expect(n.querySelector("img")).toBeNull();
    expect(n.textContent).toContain("<img");
  });
  it("explicit html and icon", () => {
    expect(el("div", { html: "<b>x</b>" }).querySelector("b")).not.toBeNull();
    expect(el("span", { icon: "close", iconSize: 12 }).querySelector("svg").getAttribute("width")).toBe("12");
  });
});

describe("reconcile — differential update", () => {
  it("keeps existing nodes, inserts, reorders and removes", () => {
    const box = el("div");
    const a = el("p", {}, "a"), b = el("p", {}, "b"), c = el("p", {}, "c");
    reconcile(box, [a, b]);
    expect([...box.children]).toEqual([a, b]);
    reconcile(box, [b, c, a]);
    expect([...box.children]).toEqual([b, c, a]);
    expect(box.children[0]).toBe(b); // same object, not a copy
    reconcile(box, [c]);
    expect([...box.children]).toEqual([c]);
    reconcile(box, []);
    expect(box.children.length).toBe(0);
  });
});

describe("esc", () => {
  it("escapes HTML characters", () => {
    expect(esc(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
    expect(esc(null)).toBe("");
  });
});

describe("formats", () => {
  it("file sizes", () => {
    expect(fmtSize(0)).toBe("");
    expect(fmtSize(512)).toBe("512 B");
    expect(fmtSize(2048)).toBe("2.0 KB");
    expect(fmtSize(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(fmtSize(3 * 1024 ** 3)).toBe("3.0 GB");
  });
  it("file sizes: decimal comma in the languages that use it", async () => {
    const { _setLanguage } = await import("../../src/i18n.js");
    try {
      for (const l of ["fr", "es", "de", "it", "pt"]) { _setLanguage(l); expect(fmtSize(1536 * 1024), l).toMatch(/^1,5 /); }
      _setLanguage("en"); expect(fmtSize(1536 * 1024)).toBe("1.5 MB");
    } finally { _setLanguage("en"); }
  });
  it("relative dates", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 29, 15, 0));
    const now = Date.now();
    expect(fmtDay(now)).toBe("Today");
    expect(fmtDay(now - 864e5)).toBe("Yesterday");
    expect(fmtDay(new Date(2026, 0, 5).getTime())).toMatch(/January/);
    expect(fmtDay(new Date(2024, 0, 5).getTime())).toMatch(/2024/);
    expect(fmtShort(now)).toBe(fmtTime(now));
    expect(fmtShort(now - 864e5)).toBe("Yesterday");
    expect(fmtShort(now - 3 * 864e5)).toMatch(/^\p{L}/u);
    expect(fmtShort(now - 30 * 864e5)).toMatch(/\d\d\/\d\d/);
    expect(fmtAgo(now - 10e3)).toBe("just now");
    expect(fmtAgo(now - 5 * 60e3)).toBe("5 min ago");
    expect(fmtAgo(now - 3 * 3600e3)).toBe("3 h ago");
    expect(fmtAgo(now - 3 * 864e5)).toMatch(/^on /);
    vi.useRealTimers();
  });
});

describe("avatars", () => {
  it("stable colour per identifier", () => {
    expect(colorFor("@alice:x")).toBe(colorFor("@alice:x"));
    expect(colorFor("")).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("initial", () => {
    expect(initials("@alice:x")).toBe("a");
    expect(initials("#general")).toBe("g");
    expect(initials("")).toBe("?");
    expect(initials(null)).toBe("?");
  });
});

describe("toast", () => {
  it("shows then removes the message; action button", () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const t = toast("Hello", "ok", ["View", action]);
    expect($("#toasts").textContent).toContain("Hello");
    expect(t.className).toContain("ok");
    t.querySelector("button").click();
    expect(action).toHaveBeenCalled();
    toast("Error", true);
    expect($("#toasts .toast.err")).not.toBeNull();
    vi.advanceTimersByTime(5000);
    expect($("#toasts").children.length).toBe(0);
    vi.useRealTimers();
  });
});

describe("menus", () => {
  it("shows the entries, runs the action and closes", () => {
    const act = vi.fn(), onClose = vi.fn();
    showMenu(10, 10, [{ title: "Title" }, { label: "One", icon: "check", checked: true, action: act }, "-", { node: el("div", { class: "custom" }) }, null, { label: "Danger", danger: true, prefix: el("span"), action: () => {} }], { onClose });
    const m = $("#ctxmenu");
    expect(m.classList.contains("hidden")).toBe(false);
    expect(m.querySelector(".menu-title").textContent).toBe("Title");
    expect(m.querySelector(".custom")).not.toBeNull();
    expect(m.querySelector("button.danger")).not.toBeNull();
    expect(m.querySelector(".check-mark")).not.toBeNull();
    m.querySelector("button").click();
    expect(act).toHaveBeenCalled();
    expect(m.classList.contains("hidden")).toBe(true);
    expect(onClose).toHaveBeenCalled();
    hideMenu(); // already closed: no effect
  });
  it("menuAt and placement above", () => {
    const anchor = el("button");
    document.body.append(anchor);
    menuAt(anchor, [{ label: "x", action: () => {} }], { alignRight: true, above: true });
    expect($("#ctxmenu").classList.contains("hidden")).toBe(false);
  });
});

describe("dialogs", () => {
  it("returns the value of the chosen button", async () => {
    const p = modal("Title", el("p", {}, "body"), [["No", "secondary", false], ["Yes", "primary", true], null]);
    expect($(".modal header").textContent).toContain("Title");
    $$(".modal footer button")[1].click();
    expect(await p).toBe(true);
    expect($(".modal")).toBeNull();
  });
  it("KEEP keeps the dialog open; Escape closes; Enter confirms", async () => {
    const fn = vi.fn(() => KEEP);
    const p = modal("T", [el("input")], [["Keep", "secondary", fn], ["OK", "primary", "ok"]], { wide: true, onOpen: () => {} });
    $(".modal footer button").click();
    await Promise.resolve();
    expect(fn).toHaveBeenCalled();
    expect($(".modal.wide")).not.toBeNull();
    $(".modal input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(await p).toBe("ok");
    const p2 = modal("T2", el("p"), []);
    $(".modal").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(await p2).toBeNull();
  });
  it("click outside the dialog; non-closable dialog; confirmModal; closeTopModal", async () => {
    const p = modal("T", el("p"), [["OK", "primary", 1]]);
    $(".modal-bg").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(await p).toBeNull();
    const locked = modal("T", el("p"), [["OK", "primary", 2]], { noClose: true });
    $(".modal-bg").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect($(".modal")).not.toBeNull();
    closeTopModal();
    expect(await locked).toBeNull();
    const c = confirmModal("Delete", "Sure?", "Delete", true);
    expect($(".modal .btn.danger")).not.toBeNull();
    $(".modal .btn.danger").click();
    expect(await c).toBe(true);
  });
});

describe("misc", () => {
  it("placeFloating positions inside the window", () => {
    const node = el("div"), anchor = el("button");
    document.body.append(node, anchor);
    placeFloating(node, anchor, 100, 100);
    expect(node.style.left).toMatch(/px$/);
    expect(node.style.top).toMatch(/px$/);
  });
  it("chime does not throw, even without audio", () => {
    expect(() => chime()).not.toThrow();
    const ctx = { currentTime: 0, destination: {}, createOscillator: () => ({ type: "", frequency: {}, connect: (g) => g, start() {}, stop() {} }), createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d) => d }) };
    globalThis.AudioContext = function () { return ctx; };
    expect(() => chime()).not.toThrow();
    delete globalThis.AudioContext;
  });
});
