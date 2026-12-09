import { describe, it, expect } from "vitest";
import { ACCOUNT_COLORS, loadRecords, newRecord, sealJson, openJson, isSealed, importAesKey, toB64, fromB64 } from "../../src/accounts.js";

const memoryStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
};
const randomKeyB64 = () => toB64(crypto.getRandomValues(new Uint8Array(32)));

describe("loadRecords — account records", () => {
  it("fresh install: no record", () => {
    const st = memoryStorage();
    expect(loadRecords(st)).toEqual([]);
    expect(st.getItem("pticha.accounts")).toBe("[]");
  });
  it("reads existing records and drops invalid entries", () => {
    const st = memoryStorage({ "pticha.accounts": JSON.stringify([{ id: "x", sessionKey: "k" }, null, { id: 3 }]) });
    expect(loadRecords(st)).toEqual([{ id: "x", sessionKey: "k" }]);
  });
  it("corrupt JSON: treated as a fresh install", () => {
    expect(loadRecords(memoryStorage({ "pticha.accounts": "{oops" }))).toEqual([]);
  });
});

describe("newRecord", () => {
  it("per-account databases and first free colour", () => {
    const rec = newRecord([{ color: ACCOUNT_COLORS[0] }], () => "1234abcd-ef00-0000-0000-000000000000");
    expect(rec).toMatchObject({ id: "a1234abcdef", sessionKey: "pticha.session.a1234abcdef", cryptoPrefix: "pticha-a1234abcdef", syncDb: "pticha-sync-a1234abcdef", color: ACCOUNT_COLORS[1], cryptoKeyed: false });
  });
  it("all colours taken: cyclic reuse", () => {
    const recs = ACCOUNT_COLORS.map((color) => ({ color }));
    expect(ACCOUNT_COLORS).toContain(newRecord(recs).color);
  });
  it("different IDs on every call", () => {
    expect(newRecord([]).id).not.toBe(newRecord([]).id);
  });
});

describe("encrypted sessions (AES-256-GCM)", () => {
  it("encryption / decryption round trip", async () => {
    const key = await importAesKey(randomKeyB64());
    const session = { userId: "@a:b", accessToken: "syt_secret_123" };
    const sealed = await sealJson(key, session);
    expect(isSealed(sealed)).toBe(true);
    expect(JSON.stringify(sealed)).not.toContain("syt_secret_123");
    expect(await openJson(key, sealed)).toEqual(session);
  });
  it("different IV on every encryption", async () => {
    const key = await importAesKey(randomKeyB64());
    const a = await sealJson(key, { x: 1 }), b = await sealJson(key, { x: 1 });
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
  });
  it("tampered data or wrong key: refused", async () => {
    const key = await importAesKey(randomKeyB64());
    const sealed = await sealJson(key, { x: 1 });
    const bytes = fromB64(sealed.data); bytes[0] ^= 1;
    await expect(openJson(key, { ...sealed, data: toB64(bytes) })).rejects.toThrow();
    await expect(openJson(await importAesKey(randomKeyB64()), sealed)).rejects.toThrow();
  });
  it("without a key: no encryption possible, and a sealed session cannot be opened", async () => {
    expect(await sealJson(null, { x: 1 })).toEqual({ x: 1 });
    const key = await importAesKey(randomKeyB64());
    await expect(openJson(null, await sealJson(key, { x: 1 }))).rejects.toThrow(/key/);
  });
  it("a plaintext session (older version) is returned as is", async () => {
    expect(await openJson(null, { userId: "@a:b" })).toEqual({ userId: "@a:b" });
  });
  it("base64 on large data", () => {
    const big = Uint8Array.from({ length: 100000 }, (_, i) => (i * 31 + 7) & 255);
    expect(fromB64(toB64(big))).toEqual(big);
  });
});
