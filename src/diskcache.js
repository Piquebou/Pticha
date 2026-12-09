// Persistent media cache, encrypted on disk (AES-256-GCM, key protected by the operating system).
// - Index: SHA-256 of the media identifier (the mxc address never appears in clear)
// - Maximum size: MAX_BYTES, files larger than MAX_ITEM are not cached; least recently used evicted first
// - All operations are asynchronous and never block rendering.
const DB = "pticha-media";
const MAX_BYTES = 500 * 1024 * 1024;
const MAX_ITEM = 25 * 1024 * 1024;

let keyP = null;
let dbP = null;

function key() {
  keyP ||= (async () => {
    try {
      const b64 = await window.desktop?.localKey?.("media-cache");
      if (!b64) return null;
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    } catch { return null; }
  })();
  return keyP;
}

function db() {
  dbP ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("m", { keyPath: "k" });                          // encrypted data
      r.result.createObjectStore("meta", { keyPath: "k" }).createIndex("t", "t"); // usage date + size
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbP;
}

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
async function hashId(id) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Returns the cached Blob (decrypted) or null. */
export async function cacheGet(id) {
  try {
    const k = await key();
    if (!k) return null;
    const d = await db();
    const hid = await hashId(id);
    const rec = await req(d.transaction("m").objectStore("m").get(hid));
    if (!rec) return null;
    const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv }, k, rec.data);
    // Refreshes the last-used date at most once a day (least recently used eviction)
    req(d.transaction("meta").objectStore("meta").get(hid)).then((m) => {
      if (m && Date.now() - m.t > 864e5) { m.t = Date.now(); d.transaction("meta", "readwrite").objectStore("meta").put(m); }
    }).catch(() => {});
    return new Blob([data], { type: rec.type });
  } catch { return null; }
}

/** Stores an encrypted Blob (in the background, without waiting). */
export function cachePut(id, blob) {
  if (!blob || blob.size > MAX_ITEM) return;
  (async () => {
    try {
      const k = await key();
      if (!k) return;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, await blob.arrayBuffer());
      const d = await db();
      const hid = await hashId(id);
      const tx = d.transaction(["m", "meta"], "readwrite");
      tx.objectStore("m").put({ k: hid, iv, data, type: blob.type });
      tx.objectStore("meta").put({ k: hid, t: Date.now(), size: data.byteLength });
      scheduleEviction();
    } catch {}
  })();
}

let evictTimer = null;
function scheduleEviction() {
  if (evictTimer) return;
  evictTimer = setTimeout(() => { evictTimer = null; (window.requestIdleCallback || setTimeout)(evict); }, 30000);
}
/** Removes the least recently used media beyond the maximum size (also run in the background). */
export async function evict() {
  try {
    const d = await db();
    const all = await req(d.transaction("meta").objectStore("meta").index("t").getAll()); // metadata only, oldest first
    let total = all.reduce((n, r) => n + (r.size || 0), 0);
    if (total <= MAX_BYTES) return;
    const tx = d.transaction(["m", "meta"], "readwrite");
    for (const r of all) {
      if (total <= MAX_BYTES * 0.9) break;
      tx.objectStore("m").delete(r.k); tx.objectStore("meta").delete(r.k);
      total -= r.size || 0;
    }
  } catch {}
}

/** Clears the cache (sign-out). */
export async function cacheClear() {
  try { (await db()).close(); } catch {}
  dbP = null;
  await new Promise((r) => { const q = indexedDB.deleteDatabase(DB); q.onsuccess = q.onerror = q.onblocked = () => r(); });
}

// Eviction at start-up, when the application is idle
setTimeout(() => (window.requestIdleCallback || setTimeout)(evict), 15000);
