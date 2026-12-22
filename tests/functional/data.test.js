// @vitest-environment node
// Application data: verification emojis, emojis, icons
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SAS_EMOJIS } from "../../src/sas.js";
import { EMOJIS, EMOJI_GROUPS } from "../../src/emojis.js";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (f) => readFileSync(join(ROOT, f), "utf8");
function files(dir, exts) {
  return readdirSync(join(ROOT, dir)).flatMap((f) => {
    const p = join(dir, f);
    return statSync(join(ROOT, p)).isDirectory() ? files(p, exts) : exts.some((e) => f.endsWith(e)) ? [p] : [];
  });
}
const PROJECT_FILES = ["main.js", "main-utils.js", "preload.js", "README.md", "SECURITY.md", "package.json", ...files("src", [".js"]), ...files("renderer", [".html", ".css"]), ...files(".github", [".yml"])];

describe("verification emojis (SAS)", () => {
  it("the 64 emojis of the Matrix specification, without variation selector, each named in every translation", () => {
    expect(SAS_EMOJIS).toHaveLength(64);
    expect(new Set(SAS_EMOJIS).size).toBe(64);
    for (const lang of ["fr", "es", "de", "it", "pt"]) {
      const dict = JSON.parse(read(`locales/${lang}.json`));
      const names = SAS_EMOJIS.map((e) => dict["sas:" + e]);
      for (const n of names) expect(typeof n === "string" && n.trim() !== "").toBe(true);
      expect(new Set(names).size, lang).toBe(64);
    }
    for (const e of SAS_EMOJIS) expect(e).not.toMatch(/\ufe0f/);
  });
});

describe("emoji list", () => {
  it("each entry has an emoji and at least one keyword", () => {
    expect(EMOJIS.length).toBeGreaterThan(200);
    for (const [em, kw] of EMOJIS) {
      expect(em.length).toBeGreaterThan(0);
      expect(kw).toMatch(/^[a-z0-9_+\- ]+$/);
    }
  });
  it("each emoji has a unique shortcode", () => {
    const first = EMOJIS.map(([, kw]) => kw.split(" ")[0]);
    expect(first.filter((c, i) => first.indexOf(c) !== i)).toEqual([]);
  });
  it("the whole Unicode set drawn by the font: flags, keycaps, every category", () => {
    expect(EMOJIS.length).toBeGreaterThan(1800);
    const has = (e) => EMOJIS.some(([em]) => em === e);
    for (const e of ["\u{1F1EB}\u{1F1F7}", "\u{1F1E9}\u{1F1EA}", "1\ufe0f\u20e3", "\u{1F51F}", "#\ufe0f\u20e3", "\u{1F3F3}\ufe0f\u200d\u{1F308}"]) expect(has(e), e).toBe(true);
    expect(EMOJI_GROUPS.map(([, key]) => key)).toEqual(["smileys-emotion", "people-body", "animals-nature", "food-drink", "travel-places", "activities", "objects", "symbols", "flags"]);
    // groups in order, each one pointing to its first emoji
    for (const [g, , i] of EMOJI_GROUPS) expect(EMOJIS[i][2]).toBe(g);
    // nothing newer than Unicode emoji 15.0 (not drawn by the bundled Twemoji 15.0 font): e.g. the phoenix (15.1)
    expect(has("\u{1F426}\u200d\u{1F525}")).toBe(false);
  });
  it("keywords in the interface languages, without accents (search \"coeur\", \"drapeau\")", () => {
    const fr = JSON.parse(read("locales/emoji/fr.json"));
    expect(fr["\u{1F1EB}\u{1F1F7}"]).toMatch(/\bdrapeau\b/);
    expect(fr["\u2764\ufe0f"]).toMatch(/\bcoeur\b/);
    for (const lang of ["fr", "es", "de", "it", "pt"]) {
      const d = JSON.parse(read(`locales/emoji/${lang}.json`));
      expect(Object.keys(d).length, lang).toBeGreaterThan(1500);
      for (const w of Object.values(d)) expect(w).toMatch(/^[a-z0-9_+\- ]+$/);
    }
  });
  it("common codes", () => {
    const code = (c) => EMOJIS.find(([, kw]) => kw.split(" ")[0] === c)?.[0];
    expect(code("heart")).toBe("❤️");
    expect(code("joy")).toBe("😂");
    expect(code("thumbsup")).toBe("👍");
    expect(code("white_check_mark")).toBe("✅");
    expect(code("one")).toBe("1\ufe0f\u20e3");
    expect(code("rocket")).toBe("🚀");
  });
});

describe("icons", () => {
  it("every icon used exists", async () => {
    const { ICON_NAMES, icon } = await import("../../src/icons.js");
    const used = new Set();
    for (const f of PROJECT_FILES.filter((f) => /\.(js|html)$/.test(f))) {
      const src = read(f);
      for (const m of src.matchAll(/data-icon="([a-z0-9-]+)"/g)) used.add(m[1]);
      for (const m of src.matchAll(/\bicon\("([a-z0-9-]+)"/g)) used.add(m[1]);
      for (const m of src.matchAll(/\bicon: "([a-z0-9-]+)"/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(20);
    for (const name of used) expect(ICON_NAMES, name).toContain(name);
    expect(icon("check", 12)).toMatch(/width="12"/);
  });
  it("hydrateIcons fills marked elements, only once", async () => {
    const { hydrateIcons } = await import("../../src/icons.js");
    const { Window } = await import("happy-dom");
    const doc = new Window().document;
    doc.body.innerHTML = '<button data-icon="close" data-size="14"></button>';
    hydrateIcons(doc);
    hydrateIcons(doc);
    expect(doc.querySelectorAll("svg")).toHaveLength(1);
    expect(doc.querySelector("svg").getAttribute("width")).toBe("14");
  });
});

