import { describe, it, expect, beforeEach, vi } from "vitest";

// Simulated disk cache (tested separately): here we check the disk → network order
const disk = new Map();
vi.mock("../../src/diskcache.js", () => ({
  cacheGet: vi.fn(async (id) => disk.get(id) || null),
  cachePut: vi.fn((id, blob) => disk.set(id, blob)),
}));
const media = await import("../../src/media.js");
const { cachePut } = await import("../../src/diskcache.js");

function fakeClient(domain, { token = "tok-" + domain } = {}) {
  return {
    getDomain: () => domain,
    getAccessToken: () => token,
    whoami: vi.fn(async () => ({})),
    mxcUrlToHttp: (mxc, w, h, method, _d, _r, auth) => `https://${domain}/${auth ? "auth" : "legacy"}/${mxc.slice(6)}${w ? `?w=${w}&m=${method}` : ""}`,
  };
}
const okBlob = (txt = "img") => new Response(new Blob([txt], { type: "image/png" }), { status: 200 });

beforeEach(() => {
  disk.clear();
  globalThis.fetch = vi.fn();
  URL.createObjectURL = vi.fn((b) => "blob:" + Math.random());
});

describe("encrypted attachments (AES-CTR + SHA-256)", () => {
  it("encryption / decryption round trip", async () => {
    const data = new TextEncoder().encode("secret content");
    const { data: ct, info } = await media.encryptAttachment(data);
    expect(info).toMatchObject({ v: "v2", key: { alg: "A256CTR", kty: "oct" } });
    expect(new Uint8Array(ct)).not.toEqual(data);
    expect(new TextDecoder().decode(await media.decryptAttachment(ct, info))).toBe("secret content");
  });
  it("invalid fingerprint: refused", async () => {
    const { data: ct, info } = await media.encryptAttachment(new Uint8Array([1, 2, 3]));
    await expect(media.decryptAttachment(ct, { ...info, hashes: { sha256: "AAAA" } })).rejects.toThrow(/fingerprint/);
    // the fingerprint is mandatory: an attachment without it is refused
    await expect(media.decryptAttachment(ct, { ...info, hashes: {} })).rejects.toThrow(/fingerprint/);
    await expect(media.decryptAttachment(ct, { ...info, hashes: undefined })).rejects.toThrow(/fingerprint/);
  });
});

describe("mediaUrl — download", () => {
  it("no signed-in account: null", async () => {
    media.setMediaClients(() => []);
    expect(await media.mediaUrl("mxc://a/1")).toBeNull();
    expect(await media.mediaUrl(null)).toBeNull();
  });
  it("first uses the account of the server hosting the media, caches it, no HTTP cache", async () => {
    const a = fakeClient("a.fr"), b = fakeClient("b.fr");
    media.setMediaClients(() => [a, b]);
    fetch.mockResolvedValue(okBlob());
    const url = await media.mediaUrl("mxc://b.fr/xyz", 96);
    expect(url).toMatch(/^blob:/);
    expect(fetch.mock.calls[0][0]).toBe("https://b.fr/auth/b.fr/xyz?w=96&m=scale");
    expect(fetch.mock.calls[0][1]).toMatchObject({ cache: "no-store", headers: { Authorization: "Bearer tok-b.fr" } });
    expect(cachePut).toHaveBeenCalledWith("mxc://b.fr/xyz|96", expect.any(Blob));
    expect(media.cachedMediaUrl("mxc://b.fr/xyz", 96)).toBe(url);
    // second call: memory, no download
    expect(await media.mediaUrl("mxc://b.fr/xyz", 96)).toBe(url);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("disk cache: no download", async () => {
    media.setMediaClients(() => [fakeClient("a.fr")]);
    disk.set("mxc://a.fr/disk|0", new Blob(["x"]));
    expect(await media.mediaUrl("mxc://a.fr/disk")).toMatch(/^blob:/);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("expired token: refresh then retry", async () => {
    const a = fakeClient("a.fr");
    media.setMediaClients(() => [a]);
    fetch.mockResolvedValueOnce(new Response("", { status: 401 })).mockResolvedValueOnce(okBlob());
    expect(await media.mediaUrl("mxc://a.fr/exp")).toMatch(/^blob:/);
    expect(a.whoami).toHaveBeenCalled();
  });
  it("fallback: unauthenticated media, then another account", async () => {
    const a = fakeClient("a.fr"), b = fakeClient("b.fr");
    media.setMediaClients(() => [a, b]);
    fetch.mockImplementation(async (url) => (url.startsWith("https://b.fr/legacy") ? okBlob() : new Response("", { status: 404 })));
    expect(await media.mediaUrl("mxc://a.fr/fallback")).toMatch(/^blob:/);
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      "https://a.fr/auth/a.fr/fallback", "https://a.fr/legacy/a.fr/fallback", "https://b.fr/auth/a.fr/fallback", "https://b.fr/legacy/a.fr/fallback",
    ]);
  });
  it("failure everywhere: null, then a retry is possible", async () => {
    media.setMediaClients(() => [fakeClient("a.fr")]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetch.mockResolvedValue(new Response("", { status: 500 }));
    expect(await media.mediaUrl("mxc://a.fr/ko")).toBeNull();
    fetch.mockResolvedValue(okBlob());
    expect(await media.mediaUrl("mxc://a.fr/ko")).toMatch(/^blob:/);
  });
  it("encrypted attachment: decrypted in memory, cached encrypted", async () => {
    media.setMediaClients(() => [fakeClient("a.fr")]);
    const { data: ct, info } = await media.encryptAttachment(new TextEncoder().encode("photo"));
    fetch.mockResolvedValue(new Response(new Blob([ct])));
    let decrypted;
    URL.createObjectURL = vi.fn((b) => { decrypted = b; return "blob:dec"; });
    expect(await media.mediaUrl("mxc://a.fr/enc", 0, info, "image/png")).toBe("blob:dec");
    expect(await decrypted.text()).toBe("photo");
    expect(decrypted.type).toBe("image/png");
    const cached = disk.get("mxc://a.fr/enc|0");
    expect(new Uint8Array(await cached.arrayBuffer())).toEqual(new Uint8Array(ct)); // the cache keeps the encrypted version
  });
  it("no account available at download time", async () => {
    let list = [fakeClient("a.fr")];
    media.setMediaClients(() => list);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = media.mediaUrl("mxc://a.fr/none");
    list = [];
    expect(await p).toBeNull();
  });
});

describe("images: dimensions and thumbnails", () => {
  function mockImage(w, h, fail = false) {
    globalThis.Image = class { set src(_v) { queueMicrotask(() => (fail ? this.onerror() : (this.naturalWidth = w, this.naturalHeight = h, this.onload()))); } };
    URL.revokeObjectURL = vi.fn();
  }
  it("imageSize", async () => {
    mockImage(640, 480);
    expect(await media.imageSize(new Blob(["x"]))).toEqual({ w: 640, h: 480 });
    mockImage(0, 0, true);
    expect(await media.imageSize(new Blob(["x"]))).toBeNull();
  });
  it("small image: no thumbnail", async () => {
    mockImage(300, 200);
    expect(await media.makeThumbnail(new Blob(["x"], { type: "image/png" }))).toBeNull();
  });
  function mockCanvas() {
    globalThis.createImageBitmap = vi.fn(async () => ({}));
    const real = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => tag !== "canvas" ? real(tag) : {
      width: 0, height: 0, getContext: () => ({ drawImage() {} }), toBlob: (cb, type) => cb(new Blob(["t"], { type })),
    });
  }
  it("large PNG: WebP thumbnail (transparency kept), proportions kept", async () => {
    mockImage(1600, 600); mockCanvas();
    const th = await media.makeThumbnail(new Blob(["x"], { type: "image/png" }));
    expect(th).toMatchObject({ w: 800, h: 300, mime: "image/webp" });
  });
  it("large JPEG photo: JPEG thumbnail", async () => {
    mockImage(1000, 2000); mockCanvas();
    const th = await media.makeThumbnail(new Blob(["x"], { type: "image/jpeg" }));
    expect(th).toMatchObject({ w: 400, h: 800, mime: "image/jpeg" });
  });
  it("unsupported thumbnail format: no thumbnail", async () => {
    mockImage(2000, 2000);
    globalThis.createImageBitmap = vi.fn(async () => ({}));
    const real = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag) => tag !== "canvas" ? real(tag) : { getContext: () => ({ drawImage() {} }), toBlob: (cb) => cb(new Blob(["t"], { type: "image/png" })) });
    expect(await media.makeThumbnail(new Blob(["x"], { type: "image/png" }))).toBeNull();
  });
});
