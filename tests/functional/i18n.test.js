// Interface language: English source texts, complete and consistent French and Spanish translations
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { t, tp, tOr, _setLanguage, resolveLanguage, locale, LANGUAGES, setLanguagePref, getLanguage } from "../../src/i18n.js";
import { SAS_EMOJIS } from "../../src/sas.js";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const LOCALES = Object.fromEntries(["fr", "es", "de", "it", "pt"].map((l) => [l, JSON.parse(readFileSync(join(ROOT, `locales/${l}.json`), "utf8"))]));
const unescape = (s) => JSON.parse(`"${s}"`);
const STR = '"((?:[^"\\\\]|\\\\.)*)"';

/** Literal texts given to T("…") and plural keys given to tp(n, "one", "other") in the code. */
function sourceKeys() {
  const keys = new Set(), plurals = new Set();
  for (const f of readdirSync(SRC).filter((f) => f.endsWith(".js") && f !== "i18n.js")) {
    const code = readFileSync(join(SRC, f), "utf8");
    for (const m of code.matchAll(new RegExp(`\\bT\\(${STR}`, "g"))) keys.add(unescape(m[1]));
    for (const m of code.matchAll(new RegExp(`\\btp\\([^,]+,\\s*${STR},\\s*${STR}`, "g"))) plurals.add(unescape(m[2]));
  }
  return { keys, plurals };
}
/** Static page texts (index.html), translated at start-up. */
function htmlKeys() {
  const html = readFileSync(join(ROOT, "renderer/index.html"), "utf8").replace(/<meta[^>]*>/g, "");
  const keys = new Set();
  for (const m of html.matchAll(/(?:title|placeholder|aria-label)="([^"]+)"/g)) keys.add(m[1]);
  for (const m of html.matchAll(/>([^<>]+)</g)) { const s = m[1].trim(); if (/[A-Za-z]{2}/.test(s)) keys.add(s); }
  return keys;
}
const placeholders = (s) => new Set([...String(s).matchAll(/\{(\d+)\}/g)].map((m) => m[1]));

afterEach(() => _setLanguage("en"));

describe("translations (French, Spanish, German, Italian, Portuguese)", () => {
  const { keys, plurals } = sourceKeys();
  for (const [lang, dict] of Object.entries(LOCALES)) {
    it(`${lang}: every interface text of the code and of the page is translated`, () => {
      expect([...keys, ...htmlKeys()].filter((k) => typeof dict[k] !== "string")).toEqual([]);
      expect([...plurals].filter((k) => typeof dict[k] !== "object")).toEqual([]);
      expect(SAS_EMOJIS.filter((e) => typeof dict["sas:" + e] !== "string")).toEqual([]);
    });
    it(`${lang}: translations are non-empty and keep the {n} placeholders`, () => {
      for (const [en, tr] of Object.entries(dict)) {
        for (const form of typeof tr === "object" ? [tr.one, tr.other] : [tr]) {
          expect(typeof form === "string" && (form.trim().length > 0 || en.trim().length === 0), en).toBe(true);
          for (const p of placeholders(form)) expect(placeholders(en).has(p) || (typeof tr === "object" && p === "0"), `${en} → ${form}`).toBe(true);
        }
      }
    });
    it(`${lang}: no obsolete key`, () => {
      const used = new Set([...keys, ...plurals, ...htmlKeys(), ...SAS_EMOJIS.map((e) => "sas:" + e)]);
      expect(Object.keys(dict).filter((k) => !used.has(k))).toEqual([]);
    });
  }
  it("every language has the same keys", () => {
    expect(Object.keys(LOCALES.es).sort()).toEqual(Object.keys(LOCALES.fr).sort());
    for (const l of ["de", "it", "pt"]) expect(Object.keys(LOCALES[l]).sort()).toEqual(Object.keys(LOCALES.fr).sort());
  });
});

describe("t, tp, tOr", () => {
  it("English is the source: texts are returned as is, with their values", () => {
    expect(t("Close")).toBe("Close");
    expect(t("Connected to {0} as {1}", "example.com", "@a:example.com")).toBe("Connected to example.com as @a:example.com");
    expect(t("Text missing from the dictionaries {0}", 7)).toBe("Text missing from the dictionaries 7");
    expect(locale()).toBe("en-GB");
  });
  it("translation into the chosen language, English fallback", () => {
    _setLanguage("fr");
    expect(t("Close")).toBe(LOCALES.fr.Close);
    expect(t("Text missing from the dictionaries {0}", 7)).toBe("Text missing from the dictionaries 7");
    expect(locale()).toBe("fr-FR");
    _setLanguage("es");
    expect(t("Close")).toBe(LOCALES.es.Close);
    expect(locale()).toBe("es-ES");
  });
  it("plurals: French treats 0 and 1 as singular", () => {
    expect(tp(1, "{0} reply", "{0} replies")).toBe("1 reply");
    expect(tp(0, "{0} reply", "{0} replies")).toBe("0 replies");
    _setLanguage("fr");
    expect(tp(0, "{0} reply", "{0} replies")).toBe(LOCALES.fr["{0} replies"].one.replace("{0}", "0"));
    expect(tp(3, "{0} reply", "{0} replies")).toBe(LOCALES.fr["{0} replies"].other.replace("{0}", "3"));
    _setLanguage("es");
    expect(tp(0, "{0} reply", "{0} replies")).toBe(LOCALES.es["{0} replies"].other.replace("{0}", "0"));
  });
  it("tOr: translation of a key when it exists, otherwise the given text", () => {
    expect(tOr("sas:🐶", "Dog")).toBe("Dog");
    _setLanguage("es");
    expect(tOr("sas:🐶", "Dog")).toBe(LOCALES.es["sas:🐶"]);
    expect(tOr("sas:unknown", "Dog")).toBe("Dog");
  });
});

describe("language choice", () => {
  it("automatic: the system language when supported, otherwise English; an explicit choice wins", () => {
    expect(resolveLanguage("auto", "fr-CA")).toBe("fr");
    expect(resolveLanguage("auto", "es-MX")).toBe("es");
    expect(resolveLanguage("auto", "en-US")).toBe("en");
    expect(resolveLanguage("auto", "de-AT")).toBe("de");
    expect(resolveLanguage("auto", "it-CH")).toBe("it");
    expect(resolveLanguage("auto", "pt-PT")).toBe("pt");
    expect(resolveLanguage("auto", "nl-NL")).toBe("en");
    expect(resolveLanguage("fr", "en-US")).toBe("fr");
    expect(resolveLanguage("en", "fr-FR")).toBe("en");
    expect(resolveLanguage("xx", "es-ES")).toBe("es");
  });
  it("each language is offered under its own name", () => {
    expect(LANGUAGES.map(([k]) => k)).toEqual(["auto", "en", "fr", "es", "de", "it", "pt"]);
    expect(LANGUAGES.find(([k]) => k === "de")[1]).toBe("Deutsch");
    expect(LANGUAGES.find(([k]) => k === "es")[1]).toBe("Español");
  });
});

describe("language choice", () => {
  afterEach(() => { localStorage.clear(); _setLanguage("en"); });
  it("a saved choice is applied and remembered; \"auto\" follows the system; anything else is ignored", () => {
    setLanguagePref("de");
    expect(localStorage.getItem("pticha.lang")).toBe("de");
    expect(getLanguage()).toBe("de");
    expect(document.documentElement.lang).toBe("de");
    expect(locale()).toBe("de-DE");
    setLanguagePref("klingon");
    expect(localStorage.getItem("pticha.lang")).toBe("de");
    expect(resolveLanguage("auto", "pt-BR")).toBe("pt");
    expect(resolveLanguage("auto", "nl-NL")).toBe("en");
    expect(resolveLanguage("it", "fr-FR")).toBe("it");
  });
});
