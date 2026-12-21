// Interface language. English is the source language; translations live in /locales/*.json.
// t("English text {0}", value) returns the translation for the current language, or the English text.
// User content (messages, room names…) never goes through here.
import FR from "../locales/fr.json";
import ES from "../locales/es.json";
import DE from "../locales/de.json";
import IT from "../locales/it.json";
import PT from "../locales/pt.json";
import NAMES from "../locales/languages.json";

const DICTS = { fr: FR, es: ES, de: DE, it: IT, pt: PT };
const SUPPORTED = ["en", "fr", "es", "de", "it", "pt"];
/** Language choices: "auto" plus each language under its own name (endonym). */
export const LANGUAGES = [["auto", "Automatic (system language)"], ...SUPPORTED.map((l) => [l, NAMES[l]])];

/** Effective language: saved choice, otherwise the system language when supported, otherwise English. */
export function resolveLanguage(pref = readPref(), systemLang = globalThis.navigator?.language || "en") {
  if (SUPPORTED.includes(pref)) return pref;
  const sys = String(systemLang).slice(0, 2).toLowerCase();
  return SUPPORTED.includes(sys) ? sys : "en";
}
function readPref() {
  try { return globalThis.localStorage?.getItem("pticha.lang") || "auto"; } catch { return "auto"; }
}

let lang = resolveLanguage();
if (globalThis.document) document.documentElement.lang = lang;

export const getLanguage = () => lang;
/** Saved choice ("auto" or a supported language); the caller reloads the interface. */
export function setLanguagePref(pref) {
  if (!LANGUAGES.some(([k]) => k === pref)) return;
  localStorage.setItem("pticha.lang", pref);
  lang = resolveLanguage(pref);
  if (globalThis.document) document.documentElement.lang = lang;
}
/** For tests. */
export function _setLanguage(l) { lang = l; }

/** Date and time formatting for the current language. */
export const locale = () => ({ fr: "fr-FR", es: "es-ES", de: "de-DE", it: "it-IT", pt: "pt-BR" })[lang] || "en-GB";

const fill = (s, args) => (args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (args[+i] ?? "")) : s);

/** Translation of an interface text; {0}, {1}… are replaced by the given values. */
export function t(en, ...args) {
  const tr = DICTS[lang]?.[en];
  return fill(typeof tr === "string" && tr ? tr : en, args);
}

/** Translation of `key` if the current language has one, otherwise `fallback` (e.g. names provided by the SDK). */
export function tOr(key, fallback) {
  const tr = DICTS[lang]?.[key];
  return typeof tr === "string" && tr ? tr : fallback;
}

/**
 * Plural: `one` / `other` are the English forms ({0} = count). Translations are stored under the `other`
 * key as { one, other }.
 */
export function tp(n, one, other, ...rest) {
  const tr = DICTS[lang]?.[other];
  const forms = tr && typeof tr === "object" ? tr : { one, other };
  const singular = lang === "fr" || lang === "pt" ? Math.abs(n) < 2 : Math.abs(n) === 1;     // French, Brazilian Portuguese: 0 and 1 are singular
  return fill(singular ? forms.one : forms.other, [n, ...rest]);
}
