// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const u = require("../../main-utils.js");

const root = path.resolve("/app/resources/app.asar/renderer");

describe("resolveAppPath — internal app:// protocol", () => {
  it("serves the interface files", () => {
    expect(u.resolveAppPath(root, "app://local/index.html")).toBe(path.join(root, "index.html"));
    expect(u.resolveAppPath(root, "app://local/pkg/module%20x.wasm")).toBe(path.join(root, "pkg", "module x.wasm"));
  });
  it("never serves a file outside the interface folder", () => {
    const attempts = ["app://local/../main.js", "app://local/%2e%2e/%2e%2e/etc/passwd", "app://local/..%2f..%2fsecret", "app://local/..%5c..%5csecret",
      "app://local/../renderer-other/x.js", "app://local/a/../../../../etc/passwd", "app://local/%2e%2e%2f%2e%2e%2fmain.js"];
    for (const url of attempts) {
      const f = u.resolveAppPath(root, url);
      expect(f === null || f.startsWith(root + path.sep), url).toBe(true);
    }
  });
  it("refuses encoded traversals that escape URL normalisation", () => {
    expect(u.resolveAppPath(root, "app://local/..%2f..%2fsecret")).toBeNull();
    expect(u.resolveAppPath(root, "app://local/%2e%2e%2f%2e%2e%2fmain.js")).toBeNull();
  });
  it("refuses the root itself (folder)", () => {
    expect(u.resolveAppPath(root, "app://local/")).toBeNull();
  });
  it("refuses another host, another protocol, an invalid encoding or a null byte", () => {
    expect(u.resolveAppPath(root, "app://other/index.html")).toBeNull();
    expect(u.resolveAppPath(root, "file:///etc/passwd")).toBeNull();
    expect(u.resolveAppPath(root, "app://local/%E0%A4%A")).toBeNull();
    expect(u.resolveAppPath(root, "app://local/a%00b")).toBeNull();
    expect(u.resolveAppPath(root, "anything")).toBeNull();
  });
});

describe("internal message checks", () => {
  it("window origin", () => {
    expect(u.isTrustedFrameUrl("app://local/index.html")).toBe(true);
    expect(u.isTrustedFrameUrl("app://local.evil/index.html")).toBe(false);
    expect(u.isTrustedFrameUrl("https://example.com/")).toBe(false);
    expect(u.isTrustedFrameUrl(undefined)).toBe(false);
  });
  it("authentication return path", () => {
    expect(u.isValidLoopbackPath("/pticha-oauth")).toBe(true);
    expect(u.isValidLoopbackPath("/pticha-sso/0f8a1c2e-1111-2222-3333-444455556666")).toBe(true);
    expect(u.isValidLoopbackPath("pticha")).toBe(false);
    expect(u.isValidLoopbackPath("/a?b=c")).toBe(false);
    expect(u.isValidLoopbackPath("//evil")).toBe(false);
    expect(u.isValidLoopbackPath("/" + "a".repeat(81))).toBe(false);
    expect(u.isValidLoopbackPath(42)).toBe(false);
  });
  it("addresses opened in the browser: http(s) only", () => {
    expect(u.isExternalUrl("https://example.com/page")).toBe(true);
    expect(u.isExternalUrl("http://example.com")).toBe(true);
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "smb://server/share", "ms-msdt:x", "https://a b", null]) expect(u.isExternalUrl(bad)).toBe(false);
  });
  it("local key names", () => {
    expect(u.isValidKeyName("media-cache")).toBe(true);
    expect(u.isValidKeyName("../secret")).toBe(false);
    expect(u.isValidKeyName("A")).toBe(false);
    expect(u.isValidKeyName("x".repeat(41))).toBe(false);
  });
  it("theme modes", () => {
    for (const m of ["light", "dark", "system"]) expect(u.isValidThemeMode(m)).toBe(true);
    expect(u.isValidThemeMode("pink")).toBe(false);
  });
  it("permissions: only notifications, clipboard, full screen", () => {
    for (const p of ["notifications", "clipboard-sanitized-write", "fullscreen"]) expect(u.isAllowedPermission(p)).toBe(true);
    for (const p of ["media", "geolocation", "openExternal", "midi", "hid", "usb", "serial"]) expect(u.isAllowedPermission(p)).toBe(false);
  });
  it("bounded icon counter", () => {
    expect(u.clampBadge(5)).toBe(5);
    expect(u.clampBadge(-3)).toBe(0);
    expect(u.clampBadge("12")).toBe(12);
    expect(u.clampBadge(1e9)).toBe(99999);
    expect(u.clampBadge("abc")).toBe(0);
    expect(u.clampBadge(2.7)).toBe(2);
  });
});

describe("start with the computer (Linux): autostart entry without command injection", () => {
  it("quoted executable, minimised start (--hidden)", () => {
    expect(u.autostartDesktopEntry("/opt/pticha/pticha")).toContain('Exec="/opt/pticha/pticha" --hidden\n');
  });
  it("special path characters escaped (Exec rules then string rules of the freedesktop specification)", () => {
    expect(u.desktopExecQuote('/home/a b/$(x)`y`"q')).toBe('"/home/a b/\\\\$(x)\\\\`y\\\\`\\\\"q"');
    expect(u.desktopExecQuote("/a\\")).toBe('"/a\\\\\\\\"');            // a trailing backslash does not close the quotes
  });
  it("relative path, line break (extra Exec line) or null character: refused", () => {
    for (const p of ["pticha", "/a\nExec=/bin/sh", "/a\rX", "/a\0", 42, null]) expect(() => u.autostartDesktopEntry(p)).toThrow();
  });
});

describe("main-process language (tray menu)", () => {
  it("English, French, Spanish, German, Italian or Portuguese only; any other value → English", () => {
    expect(u.isValidLanguage("en") && u.isValidLanguage("fr") && u.isValidLanguage("es")).toBe(true);
    expect(u.isValidLanguage("de") && u.isValidLanguage("it") && u.isValidLanguage("pt")).toBe(true);
    expect(u.mainText("pt", "unread", 0)).toBe("0 não lida");                    // Brazilian Portuguese: 0 is singular
    for (const l of ["nl", "", null, "../x", 1]) expect(u.isValidLanguage(l)).toBe(false);
    expect(u.mainText("en", "quit")).toBe("Quit");
    expect(u.mainText("xx", "quit")).toBe("Quit");
    expect(u.mainText("en", "unread", 3)).toBe("3 unread");
    expect(u.mainText("fr", "unread", 3)).toBe("3 non lus");
    expect(u.mainText("fr", "unread", 1)).toBe("1 non lu");
  });
});

describe("notifications with a reply", () => {
  const ok = { id: "n-1", title: "Bob · team", body: "Hello", initial: "B", color: "#0b6e6a", canReply: true, mode: "popup", labels: { reply: "Reply", send: "Send" } };
  it("notification data cleaned: invalid id refused, texts bounded, unknown mode → native, booleans strict", () => {
    expect(u.cleanNotification(ok)).toMatchObject({ id: "n-1", title: "Bob · team", body: "Hello", canReply: true, mode: "popup", labels: { reply: "Reply", send: "Send", close: "" } });
    for (const bad of [null, "x", {}, { ...ok, id: "../x" }, { ...ok, id: "a".repeat(65) }, { ...ok, id: 3 }]) expect(u.cleanNotification(bad)).toBeNull();
    const c = u.cleanNotification({ ...ok, title: "t".repeat(500), body: { evil: 1 }, canReply: "yes", mode: "x", color: "red;}" });
    expect(c.title).toHaveLength(200);
    expect(c).toMatchObject({ body: "", canReply: false, mode: "native", color: "" });
  });
  it("replies: trimmed and bounded; empty or not text refused", () => {
    expect(u.cleanReply("  hi  ")).toBe("hi");
    expect(u.cleanReply("x".repeat(5000))).toHaveLength(4000);
    for (const bad of ["", "   ", null, 42, {}]) expect(u.cleanReply(bad)).toBeNull();
  });
  it("quick-reply window: bottom right of the work area, height bounded", () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 };
    expect(u.popupBounds(wa, 200)).toEqual({ x: 1528, y: 828, width: 380, height: 200 });
    expect(u.popupBounds(wa, 5000).height).toBe(1016);
    expect(u.popupBounds({ x: 100, y: 50, width: 800, height: 600 }, 0)).toEqual({ x: 508, y: 578, width: 380, height: 60 });
    expect(u.popupBounds({ x: 0, y: 0, width: 0, height: 0 }, 240)).toEqual({ x: 0, y: 0, width: 380, height: 240 });   // no display known
  });
});

describe("right-click menu", () => {
  it("input field: spelling suggestions, then undo / cut / copy / paste / select all, according to what is possible", () => {
    const items = u.contextMenuItems({ isEditable: true, misspelledWord: "helo", dictionarySuggestions: ["hello", "help"], editFlags: { canCopy: true, canPaste: true } });
    expect(items.filter((i) => i !== "-").map((i) => i.id)).toEqual(["suggest", "suggest", "addToDictionary", "undo", "redo", "cut", "copy", "paste", "selectAll"]);
    expect(items.find((i) => i.id === "cut").enabled).toBe(false);
    expect(items.find((i) => i.id === "paste").enabled).toBe(true);
  });
  it("message text: copy the selection; links and images: copy their address or the image", () => {
    expect(u.contextMenuItems({ selectionText: "Hello" }).map((i) => i.id)).toEqual(["copy"]);
    expect(u.contextMenuItems({ linkURL: "https://example.com", mediaType: "image", hasImageContents: true }).map((i) => i.id)).toEqual(["copyLink", "copyImage"]);
  });
  it("nothing to offer (or a javascript: link): no menu", () => {
    expect(u.contextMenuItems({ selectionText: "  " })).toEqual([]);
    expect(u.contextMenuItems({ linkURL: "javascript:alert(1)" })).toEqual([]);
    expect(u.contextMenuItems()).toEqual([]);
  });
  it("labels translated in every language", () => {
    for (const l of ["en", "fr", "es", "de", "it", "pt"]) for (const k of ["undo", "redo", "cut", "copy", "paste", "selectAll", "copyLink", "copyImage", "addToDictionary"])
      expect(u.mainText(l, k), `${l}.${k}`).not.toBe(l === "en" ? undefined : u.mainText("en", k));
  });
});

describe("main-process texts", () => {
  it("main-process texts available in French, English and Spanish", () => {
    for (const l of ["fr", "en", "es"]) for (const k of ["open", "quit", "activeTitle", "activeTray", "activeNoTray", "authOk", "authFail", "authBack", "about", "quitApp"])
      expect(typeof u.mainText(l, k), `${l}.${k}`).toBe("string");
    expect(u.mainText("es", "unread", 2)).toBe("2 sin leer");
  });
});

describe("new version notice", () => {
  it("compares versions number by number", () => {
    expect(u.isNewerVersion("1.2.0", "1.1.9")).toBe(true);
    expect(u.isNewerVersion("1.10.0", "1.9.0")).toBe(true);
    expect(u.isNewerVersion("v2.0.0", "1.99.99")).toBe(true);
    expect(u.isNewerVersion("1.1.4", "1.1.4")).toBe(false);
    expect(u.isNewerVersion("1.1.3", "1.1.4")).toBe(false);
    expect(u.isNewerVersion("1.2.0-beta.1", "1.1.0")).toBe(false);      // pre-releases ignored
    expect(u.isNewerVersion("garbage", "1.0.0")).toBe(false);
  });
  it("only a newer published release of the project is offered, as a link to its release page", () => {
    expect(u.newerRelease({ tag_name: "v1.2.0", html_url: "https://evil.example/x" }, "1.1.4"))
      .toEqual({ version: "1.2.0", url: "https://github.com/Piquebou/Pticha/releases/tag/v1.2.0" });   // the address is never taken from the answer
    expect(u.newerRelease({ tag_name: "v1.1.4" }, "1.1.4")).toBeNull();
    expect(u.newerRelease({ tag_name: "v1.3.0", draft: true }, "1.1.4")).toBeNull();
    expect(u.newerRelease({ tag_name: "v1.3.0", prerelease: true }, "1.1.4")).toBeNull();
    expect(u.newerRelease({ tag_name: "v1.3.0\"><script>" }, "1.1.4")).toBeNull();
    expect(u.newerRelease(null, "1.1.4")).toBeNull();
    expect(u.newerRelease("x", "1.1.4")).toBeNull();
  });
  it("offered only when the release has an installer for the system (macOS files can come later)", () => {
    const release = { tag_name: "v1.3.0", assets: [{ name: "pticha-1.3.0-setup.exe" }, { name: "pticha-1.3.0-amd64.deb" }, { name: "SHA256SUMS.txt" }] };
    expect(u.newerRelease(release, "1.2.4", "win32")?.version).toBe("1.3.0");
    expect(u.newerRelease(release, "1.2.4", "linux")?.version).toBe("1.3.0");
    expect(u.newerRelease(release, "1.2.4", "darwin")).toBeNull();
    expect(u.newerRelease({ ...release, assets: [...release.assets, { name: "pticha-1.3.0-arm64.dmg" }] }, "1.2.4", "darwin")?.version).toBe("1.3.0");
    expect(u.newerRelease({ tag_name: "v1.3.0" }, "1.2.4", "win32")).toBeNull();          // no file list
    expect(u.newerRelease(release, "1.2.4", "freebsd")).toBeNull();
  });
});

describe("microphone (voice messages)", () => {
  it("only a request for sound alone is accepted", () => {
    expect(u.isAudioOnlyRequest("media", { mediaTypes: ["audio"] })).toBe(true);
    expect(u.isAudioOnlyRequest("media", { mediaTypes: ["audio", "video"] })).toBe(false);
    expect(u.isAudioOnlyRequest("media", { mediaTypes: ["video"] })).toBe(false);
    expect(u.isAudioOnlyRequest("media", { mediaTypes: [] })).toBe(false);
    expect(u.isAudioOnlyRequest("media", {})).toBe(false);
    expect(u.isAudioOnlyRequest("geolocation", { mediaTypes: ["audio"] })).toBe(false);
  });
});

describe("administrator policies", () => {
  it("environment variable, on every system", () => {
    expect(u.readPolicies({ platform: "linux", env: { pticha_update_check: "0" } })).toEqual({ updateCheck: false });
    expect(u.readPolicies({ platform: "darwin", env: { pticha_update_check: "false" } })).toEqual({ updateCheck: false });
    expect(u.readPolicies({ platform: "linux", env: { pticha_update_check: "1" } })).toEqual({});
    expect(u.readPolicies({ platform: "linux", env: {} })).toEqual({});
  });
  it("Windows: registry value UpdateCheck = 0 under HKLM\\SOFTWARE\\Policies\\pticha", () => {
    const asked = [];
    const reg = (out) => (key, value) => { asked.push([key, value]); return out; };
    expect(u.readPolicies({ platform: "win32", regQuery: reg("\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\pticha\r\n    UpdateCheck    REG_DWORD    0x0\r\n") })).toEqual({ updateCheck: false });
    expect(asked[0]).toEqual(["HKLM\\SOFTWARE\\Policies\\pticha", "UpdateCheck"]);
    expect(u.readPolicies({ platform: "win32", regQuery: reg("    UpdateCheck    REG_DWORD    0x1") })).toEqual({});
    expect(u.readPolicies({ platform: "win32", regQuery: reg("    UpdateCheck    REG_SZ    false") })).toEqual({ updateCheck: false });
    expect(u.readPolicies({ platform: "win32", regQuery: () => { throw new Error("not found"); } })).toEqual({});
  });
  it("macOS and Linux: policy file", () => {
    const files = { "/etc/pticha/policies.json": '{"updateCheck": false}', "/Library/Application Support/pticha/policies.json": '{"updateCheck": 0}' };
    const readFile = (p) => files[p] ?? null;
    expect(u.readPolicies({ platform: "linux", readFile })).toEqual({ updateCheck: false });
    expect(u.readPolicies({ platform: "darwin", readFile })).toEqual({ updateCheck: false });
    expect(u.readPolicies({ platform: "linux", readFile: () => '{"updateCheck": true}' })).toEqual({});
    expect(u.readPolicies({ platform: "linux", readFile: () => "not json" })).toEqual({});
    expect(u.policyFile("win32")).toBeNull();
  });
});
