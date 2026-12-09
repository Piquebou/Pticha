// Account records and session encryption (pure functions, storage and key injected → testable)
import { t as T, locale } from "./i18n.js";

export const ACCOUNT_COLORS = ["#0b6e6a", "#8c209a", "#c2410c", "#1d4ed8", "#be185d", "#4d7c0f"];

/** Saved records; migrates the single-account installation (previous databases kept, nothing lost). */
export function loadRecords(storage) {
  let recs = null;
  try { recs = JSON.parse(storage.getItem("pticha.accounts") || "null"); } catch {}
  if (Array.isArray(recs)) return recs.filter((r) => r && typeof r.id === "string" && typeof r.sessionKey === "string");
  recs = [];

  storage.setItem("pticha.accounts", JSON.stringify(recs));
  return recs;
}

/** New record: random identifier, per-account databases, first free colour. */
export function newRecord(records, uuid = () => crypto.randomUUID()) {
  const id = "a" + uuid().replace(/-/g, "").slice(0, 10);
  const used = new Set(records.map((r) => r.color));
  return {
    id, label: "",
    color: ACCOUNT_COLORS.find((c) => !used.has(c)) || ACCOUNT_COLORS[records.length % ACCOUNT_COLORS.length],
    sessionKey: "pticha.session." + id, cryptoPrefix: "pticha-" + id, syncDb: "pticha-sync-" + id, cryptoKeyed: false, nagKey: "pticha.cryptoNag." + id,
  };
}

export const toB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Encrypts an object (AES-256-GCM, random IV) → { v: 2, iv, data }; without a key, the object is returned as is. */
export async function sealJson(key, obj) {
  if (!key) return obj;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  return { v: 2, iv: toB64(iv), data: toB64(data) };
}
export const isSealed = (o) => !!o && o.v === 2 && typeof o.iv === "string" && typeof o.data === "string";

/** Decrypts a sealed object; throws if the key is missing or the data has been tampered with. */
export async function openJson(key, sealed) {
  if (!isSealed(sealed)) return sealed;
  if (!key) throw new Error(T("session protection key not found"));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(sealed.iv) }, key, fromB64(sealed.data));
  return JSON.parse(new TextDecoder().decode(pt));
}

/** Imports a raw base64 key (32 bytes) for AES-GCM. */
export const importAesKey = (b64) => crypto.subtle.importKey("raw", fromB64(b64), "AES-GCM", false, ["encrypt", "decrypt"]);
