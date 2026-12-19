// Matrix media: authenticated download (MSC3916), encrypted attachments (AES-CTR), encrypted disk cache
import { t as T } from "./i18n.js";
import { cacheGet, cachePut } from "./diskcache.js";
// Several accounts possible: a media file is downloaded through the account whose server hosts it
// (essential for non-federated company servers), then through the others as a fallback.
let getClients = () => [];
const cache = new Map();
const resolved = new Map();
export const setMediaClients = (fn) => { getClients = fn; };
function clientsFor(mxc) {
  const all = getClients().filter(Boolean);
  const server = (mxc.match(/^mxc:\/\/([^/]+)\//) || [])[1];
  return [...all.filter((c) => c.getDomain?.() === server), ...all.filter((c) => c.getDomain?.() !== server)];
}
/** Already downloaded URL (synchronous): avoids the initials → image flicker on every render. */
export const cachedMediaUrl = (mxc, size = 0) => resolved.get(mxc + "|" + size);

async function fetchBlob(client, url, auth, retry = true) {
  // cache: "no-store": the browser HTTP cache would keep a plaintext copy on disk;
  // pticha uses its own encrypted cache instead (diskcache.js).
  const r = await fetch(url, { cache: "no-store", headers: auth ? { Authorization: "Bearer " + client.getAccessToken() } : {} });
  if (r.status === 401 && auth && retry) {
    // Expired OIDC token: a request through the SDK triggers its refresh, then we retry
    await client.whoami().catch(() => {});
    return fetchBlob(client, url, auth, false);
  }
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.blob();
}

async function download(mxc, w, h, method) {
  let err = new Error(T("no account signed in"));
  for (const client of clientsFor(mxc)) {
    try { return await fetchBlob(client, client.mxcUrlToHttp(mxc, w, h, method, false, true, true), true); } catch (e) { err = e; }
    try { return await fetchBlob(client, client.mxcUrlToHttp(mxc, w, h, method, false, true, false), false); } catch (e) { err = e; }
  }
  throw err;
}

/** Download with the encrypted disk cache: disk first, otherwise network (then cached in the background). */
async function cachedDownload(mxc, size) {
  const id = mxc + "|" + size;
  const hit = await cacheGet(id);
  if (hit) return hit;
  // "scale" thumbnail: original proportions kept (no square crop), transparent PNGs preserved
  const blob = size ? await download(mxc, size, size, "scale") : await download(mxc);
  cachePut(id, blob);
  return blob;
}

/** blob: URL of a media file. size > 0 => thumbnail (proportions kept); file => Matrix encrypted attachment. */
export function mediaUrl(mxc, size = 0, file = null, mimetype = null) {
  if (!mxc || !getClients().length) return Promise.resolve(null);
  const key = mxc + "|" + size;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    try {
      let url;
      if (file) {
        // The file encrypted by Matrix is cached as is (encrypted), then decrypted in memory
        const data = await decryptAttachment(await (await cachedDownload(mxc, 0)).arrayBuffer(), file);
        url = URL.createObjectURL(new Blob([data], { type: mimetype || "application/octet-stream" }));
      } else {
        url = URL.createObjectURL(await cachedDownload(mxc, size));
      }
      resolved.set(key, url);
      return url;
    } catch (e) {
      console.warn("media", mxc, e);
      cache.delete(key);
      return null;
    }
  })();
  cache.set(key, p);
  return p;
}

const b64url = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const toB64 = (b) => { let s = ""; const a = new Uint8Array(b); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s).replace(/=+$/, ""); };

export async function decryptAttachment(data, info) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  // fingerprint required by the specification: without it, a modified file could not be detected
  if (typeof info?.hashes?.sha256 !== "string" || toB64(hash) !== info.hashes.sha256.replace(/=+$/, "")) throw new Error(T("Invalid file fingerprint"));
  const key = await crypto.subtle.importKey("jwk", info.key, { name: "AES-CTR" }, false, ["decrypt"]);
  return crypto.subtle.decrypt({ name: "AES-CTR", counter: b64url(info.iv), length: 64 }, key, data);
}

export async function encryptAttachment(data) {
  const key = await crypto.subtle.generateKey({ name: "AES-CTR", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = new Uint8Array(16);
  crypto.getRandomValues(iv.subarray(0, 8));
  const ct = await crypto.subtle.encrypt({ name: "AES-CTR", counter: iv, length: 64 }, key, data);
  const jwk = await crypto.subtle.exportKey("jwk", key);
  return {
    data: ct,
    info: { v: "v2", key: { alg: "A256CTR", ext: true, k: jwk.k, key_ops: ["encrypt", "decrypt"], kty: "oct" }, iv: toB64(iv), hashes: { sha256: toB64(await crypto.subtle.digest("SHA-256", ct)) } },
  };
}

export function imageSize(blob) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => { res({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(img.src); };
    img.onerror = () => res(null);
    img.src = URL.createObjectURL(blob);
  });
}

/** Preview (max 800 px) of large images: transparent WebP when the image may have an alpha channel, JPEG otherwise. */
export async function makeThumbnail(blob, max = 800) {
  const s = await imageSize(blob);
  if (!s || (s.w <= max && s.h <= max)) return null;
  const r = Math.min(max / s.w, max / s.h);
  const c = document.createElement("canvas");
  c.width = Math.round(s.w * r); c.height = Math.round(s.h * r);
  const img = await createImageBitmap(blob);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const alpha = /png|webp|gif|svg|avif/i.test(blob.type || "");
  const mime = alpha ? "image/webp" : "image/jpeg";
  const out = await new Promise((r2) => c.toBlob(r2, mime, 0.85));
  if (!out || out.type !== mime) return null;
  return { blob: out, w: c.width, h: c.height, mime };
}
