import { describe, it, expect, beforeEach, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";

const keyB64 = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const flush = () => new Promise((r) => setTimeout(r, 30));
/** Waits until a background write has really finished (robust under load). */
async function waitFor(fn, timeout = 3000) {
  const end = Date.now() + timeout;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 20)); }
}

async function freshCache({ key = keyB64 } = {}) {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  window.desktop = { localKey: vi.fn(async () => key) };
  return import("../../src/diskcache.js");
}
const rawRecords = () => new Promise((resolve) => {
  const r = indexedDB.open("pticha-media", 1);
  r.onsuccess = () => {
    if (!r.result.objectStoreNames.contains("m")) { r.result.close(); return resolve([]); }   // database never created
    const q = r.result.transaction("m").objectStore("m").getAll();
    q.onsuccess = () => { resolve(q.result); r.result.close(); };
  };
});

beforeEach(() => { vi.useRealTimers(); });

describe("encrypted media disk cache", () => {
  it("round trip: content and type are restored", async () => {
    const c = await freshCache();
    c.cachePut("mxc://a/1|0", new Blob(["plaintext-image"], { type: "image/png" }));
    const got = await waitFor(() => c.cacheGet("mxc://a/1|0"));
    expect(await got.text()).toBe("plaintext-image");
    expect(got.type).toBe("image/png");
    expect(window.desktop.localKey).toHaveBeenCalledWith("media-cache");
  });
  it("on disk: encrypted content and hashed media ID", async () => {
    const c = await freshCache();
    c.cachePut("mxc://server/secret|0", new Blob(["plaintext-image"]));
    // wait through the module itself: opening the database too early would create it without its tables
    await waitFor(() => c.cacheGet("mxc://server/secret|0"));
    const [rec] = await rawRecords();
    expect(rec.k).toMatch(/^[0-9a-f]{64}$/);
    expect(rec.k).not.toContain("server");
    const bytes = new TextDecoder("latin1").decode(new Uint8Array(rec.data));
    expect(bytes).not.toContain("plaintext-image");
  });
  it("missing from the cache: null", async () => {
    const c = await freshCache();
    expect(await c.cacheGet("mxc://a/absent|0")).toBeNull();
  });
  it("without system protection (no key): nothing is written to disk", async () => {
    const c = await freshCache({ key: null });
    c.cachePut("mxc://a/1|0", new Blob(["x"]));
    await flush();
    expect(await c.cacheGet("mxc://a/1|0")).toBeNull();
    expect(await rawRecords()).toEqual([]);
  });
  it("local key unavailable (error): cache disabled", async () => {
    vi.resetModules();
    globalThis.indexedDB = new IDBFactory();
    window.desktop = { localKey: vi.fn(async () => { throw new Error("refused"); }) };
    const c = await import("../../src/diskcache.js");
    expect(await c.cacheGet("x")).toBeNull();
  });
  it("files that are too large are not cached", async () => {
    const c = await freshCache();
    c.cachePut("big|0", { size: 26 * 1024 * 1024 });
    c.cachePut("empty|0", null);
    await flush();
    expect(await rawRecords()).toEqual([]);
  });
  it("tampered data on disk: ignored", async () => {
    const c = await freshCache();
    c.cachePut("alt|0", new Blob(["x"]));
    await flush();
    await new Promise((resolve) => {
      const r = indexedDB.open("pticha-media", 1);
      r.onsuccess = () => {
        const st = r.result.transaction("m", "readwrite").objectStore("m");
        const q = st.getAll();
        q.onsuccess = () => { const rec = q.result[0]; new Uint8Array(rec.data)[0] ^= 1; st.put(rec).onsuccess = () => { r.result.close(); resolve(); }; };
      };
    });
    expect(await c.cacheGet("alt|0")).toBeNull();
  });
  it("full clear (sign-out)", async () => {
    const c = await freshCache();
    c.cachePut("a|0", new Blob(["x"]));
    await flush();
    await c.cacheClear();
    expect(await c.cacheGet("a|0")).toBeNull();
  });
  it("eviction of the least recently used media beyond the limit", async () => {
    const c = await freshCache();
    for (const id of ["old|0", "middle|0", "recent|0"]) c.cachePut(id, new Blob([id]));
    await flush();
    // simulated metadata: 3 × 200 MB (beyond the 500 MB allowed), increasing usage dates
    await new Promise((resolve) => {
      const r = indexedDB.open("pticha-media", 1);
      r.onsuccess = () => {
        const st = r.result.transaction("meta", "readwrite").objectStore("meta");
        const q = st.getAll();
        q.onsuccess = () => {
          for (const m of q.result) { m.size = 200 * 1024 * 1024; st.put(m); }
          st.transaction.oncomplete = () => { r.result.close(); resolve(); };
        };
      };
    });
    await c.evict();
    await flush();
    const left = await rawRecords();
    expect(left.length).toBe(2);  // brought back under 90 % of the limit: one media removed
  });
  it("eviction without overflow: nothing is removed", async () => {
    const c = await freshCache();
    c.cachePut("a|0", new Blob(["x"]));
    await flush();
    await c.evict();
    expect(await rawRecords()).toHaveLength(1);
  });
});
