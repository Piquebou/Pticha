import { describe, it, expect, beforeEach, vi } from "vitest";

// The module applies the remembered theme as soon as it loads: it is reloaded for each scenario
async function loadTheme(stored) {
  vi.resetModules();
  localStorage.clear();
  if (stored) localStorage.setItem("pticha.theme", JSON.stringify(stored));
  document.documentElement.removeAttribute("style");
  document.body.innerHTML = '<nav class="navbar"></nav><aside class="sidebar"></aside><main id="main"></main><aside id="contextbar"></aside>';
  window.desktop = { setTheme: vi.fn() };
  return import("../../src/theme.js");
}
const root = () => document.documentElement;

beforeEach(() => { delete window.desktop; });

describe("normalisation and comparison", () => {
  it("invalid values brought back to defaults", async () => {
    const t = await loadTheme();
    expect(t.normalize(null)).toEqual({ mode: "light", colors: {}, accent: "" });
    expect(t.normalize({ mode: "pink", colors: { sidebar: "red", main: "#ABCDEF", unknown: "#000000" }, accent: "#12" })).toEqual({ mode: "light", colors: { main: "#abcdef" }, accent: "" });
    expect(t.sameTheme({ mode: "dark" }, { mode: "dark", colors: {} })).toBe(true);
    expect(t.sameTheme({ mode: "dark" }, { mode: "light" })).toBe(false);
  });
  it("unreadable remembered theme: default theme", async () => {
    vi.resetModules();
    localStorage.setItem("pticha.theme", "{oops");
    const t = await import("../../src/theme.js");
    expect(t.getTheme().mode).toBe("light");
  });
});

describe("light / dark / automatic modes", () => {
  it("applies the remembered theme on load", async () => {
    await loadTheme({ mode: "dark" });
    expect(root().dataset.theme).toBe("dark");
  });
  it("changes mode and notifies the main process and the saver", async () => {
    const t = await loadTheme();
    const saved = vi.fn();
    t.onThemeChange(saved);
    t.applyTheme({ mode: "dark" });
    expect(root().dataset.theme).toBe("dark");
    expect(window.desktop.setTheme).toHaveBeenCalledWith("dark");
    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ mode: "dark" }));
    expect(JSON.parse(localStorage.getItem("pticha.theme")).mode).toBe("dark");
    t.applyTheme({ mode: "light" }, { silent: true });
    expect(saved).toHaveBeenCalledTimes(1);
  });
  it("automatic: follows the system setting", async () => {
    const t = await loadTheme();
    expect(t.effectiveMode({ mode: "system" })).toBe(window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    expect(t.effectiveMode({ mode: "dark" })).toBe("dark");
  });
});

describe("custom colours and readability", () => {
  it("dark background: light text in the area", async () => {
    const t = await loadTheme();
    t.applyTheme({ mode: "light", colors: { main: "#1d2b45" } });
    expect(root().style.getPropertyValue("--bg-main")).toBe("#1d2b45");
    const main = document.querySelector("#main");
    expect(main.style.getPropertyValue("--text")).toBe("#e6e8eb");
    expect(main.style.getPropertyValue("--bg-input")).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("light background: dark text in the area", async () => {
    const t = await loadTheme();
    t.applyTheme({ mode: "dark", colors: { panel: "#fafafa" } });
    expect(document.querySelector("#contextbar").style.getPropertyValue("--text")).toBe("#30323c");
  });
  it("the list colour also applies to the navigation bar when it has none of its own", async () => {
    const t = await loadTheme();
    t.applyTheme({ colors: { sidebar: "#202020" } });
    expect(root().style.getPropertyValue("--bg-nav")).toBe("#202020");
    expect(document.querySelector(".navbar").style.getPropertyValue("--text")).toBe("#e6e8eb");
    t.applyTheme({ colors: { sidebar: "#202020", nav: "#eeeeee" } });
    expect(root().style.getPropertyValue("--bg-nav")).toBe("#eeeeee");
  });
  it("going back to defaults clears the overrides", async () => {
    const t = await loadTheme();
    t.applyTheme({ colors: { main: "#000000" }, accent: "#0b8f7a" });
    t.applyTheme(t.DEFAULT_THEME);
    expect(root().style.getPropertyValue("--bg-main")).toBe("");
    expect(root().style.getPropertyValue("--primary")).toBe("");
    expect(document.querySelector("#main").style.getPropertyValue("--text")).toBe("");
  });
  it("accent colour and its variants", async () => {
    const t = await loadTheme();
    t.applyTheme({ accent: "#0b8f7a" });
    expect(root().style.getPropertyValue("--primary")).toBe("#0b8f7a");
    expect(root().style.getPropertyValue("--primary-hover")).toMatch(/^#[0-9a-f]{6}$/);
    expect(root().style.getPropertyValue("--primary-light")).toBe("rgba(11,143,122,0.14)");
  });
  it("area missing from the document: no error", async () => {
    const t = await loadTheme();
    document.body.innerHTML = "";
    expect(() => t.applyTheme({ colors: { main: "#000000", sidebar: "#ffffff" } })).not.toThrow();
  });
});

describe("cssColor — value for a colour picker", () => {
  it("reads hexadecimal and rgb notations", async () => {
    const t = await loadTheme();
    root().style.setProperty("--x1", "#AbCdEf");
    root().style.setProperty("--x2", "#abc");
    root().style.setProperty("--x3", "rgb(11, 143, 300)");
    root().style.setProperty("--x4", "rgba(1,2,3,.5)");
    expect(t.cssColor("--x1")).toBe("#abcdef");
    expect(t.cssColor("--x2")).toBe("#aabbcc");
    expect(t.cssColor("--x3")).toBe("#0b8fff");
    expect(t.cssColor("--x4")).toBe("#010203");
  });
  it("other notations: graphics engine when available, otherwise white", async () => {
    const t = await loadTheme();
    root().style.setProperty("--x5", "teal");
    const real = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => (tag === "canvas" ? { getContext: () => null } : real(tag)));
    expect(t.cssColor("--x5")).toBe("#ffffff");
    let fill = "#000000";
    document.createElement.mockImplementation((tag) => (tag === "canvas" ? { getContext: () => ({ set fillStyle(v) { fill = v === "teal" ? "#008080" : v; }, get fillStyle() { return fill; } }) } : real(tag)));
    expect(t.cssColor("--x5")).toBe("#008080");
  });
});

describe("accessibility: button text on the chosen accent colour", () => {
  it("black or white, whichever contrasts best", async () => {
    const { onColor } = await import("../../src/theme.js");
    expect(onColor("#156ff5")).toBe("#ffffff");
    expect(onColor("#0040c1")).toBe("#ffffff");
    expect(onColor("#f5c518")).toBe("#000000");
    expect(onColor("#7cb3ff")).toBe("#000000");
  });
});
