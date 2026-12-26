// Regression tests: each test reproduces a bug already fixed, so that it does not come back.
import { describe, it, expect, vi } from "vitest";
import { EMOJIS } from "../../src/emojis.js";
import { toHtml, closeOpenFence } from "../../src/markdown.js";
import { roomNotifyRights, matrixToTarget, prepareOutgoing, isInsecureServer, notificationsMuted, isDirectMention } from "../../src/logic.js";
import { toB64, fromB64 } from "../../src/accounts.js";
import { reconcile, el } from "../../src/util.js";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const require = createRequire(import.meta.url);
const { resolveAppPath, isValidLoopbackPath } = require("../../main-utils.js");

describe("emojis", () => {
  it(":heart: gave 💘 instead of ❤️ (duplicate shortcodes)", () => {
    const code = (c) => EMOJIS.find(([, kw]) => kw.split(" ")[0] === c)?.[0];
    expect(code("heart")).toBe("❤️");
    const first = EMOJIS.map(([, kw]) => kw.split(" ")[0]);
    expect(new Set(first).size).toBe(first.length);
  });
  it("\"Here is the list:\" + Enter must not insert an emoji (a lone \":\" preselects nothing)", () => {
    // rule: the emoji list only opens after a space or at the start of a line, and a ":" without a letter preselects nothing
    expect(/(^|\s):([a-z0-9_+-]*)$/i.exec("Here is the list :")[2]).toBe("");
    expect(/(^|\s):([a-z0-9_+-]*)$/i.test("Time 12:30")).toBe(false);
  });
});

describe("mentions and links", () => {
  it("an encoded mention (%40bob%3Aserver) was not recognised as a pill", () => {
    expect(matrixToTarget("https://matrix.to/#/%40bob%3Aexample.com")).toBe("@bob:example.com");
  });
  it("@all / @here: room mention, leaving e-mail addresses alone", () => {
    expect(prepareOutgoing("@all", new Map()).roomMention).toBe(true);
    expect(prepareOutgoing("write@all.fr", new Map()).roomMention).toBe(false);
  });
});

describe("formatting", () => {
  it("*bold* with a single asterisk (team messaging habit); no italics in snake_case", () => {
    expect(toHtml("*bold*")).toBe("<strong>bold</strong>");
    expect(toHtml("my_variable_x")).toBe("my_variable_x");
  });
  it("message edited into a code block (```text``` on one line): it was shown empty, the 1st word taken for a language", () => {
    expect(toHtml("```const x = 1;```")).toBe("<pre><code>const x = 1;</code></pre>");
    expect(toHtml("```hello```")).toBe("<pre><code>hello</code></pre>");
    expect(toHtml(closeOpenFence("```const x = 1;"))).toBe("<pre><code>const x = 1;</code></pre>");
    expect(toHtml("```js\nconst a = 1;\n```")).toBe('<pre><code class="language-js">const a = 1;</code></pre>');   // language still recognised
  });
  it("Enter inside a code block sends the message: the unclosed block is closed automatically", () => {
    expect(toHtml(closeOpenFence("```js\nconst a = 1;"))).toBe('<pre><code class="language-js">const a = 1;</code></pre>');
  });
});

describe("notifications", () => {
  it("\"Busy\" status: a direct mention still notifies (it was lost)", () => {
    const content = { body: "Alice can you approve?", "m.mentions": { user_ids: ["@alice:example.com"] } };
    expect(notificationsMuted("busy", { directMention: isDirectMention(content, "@alice:example.com", "Alice") })).toBe(false);
  });
  it("\"Busy\" status: a direct message still notifies", () => {
    expect(notificationsMuted("busy", { directMessage: true })).toBe(false);
  });
});

describe("main process", () => {
  it("app://local/ returned the root folder instead of being refused", () => {
    expect(resolveAppPath("/app/renderer", "app://local/")).toBeNull();
  });
  it("random SSO return path accepted (protection against token injection)", () => {
    expect(isValidLoopbackPath("/pticha-sso/" + crypto.randomUUID())).toBe(true);
  });
  it("local http:// server accepted without a warning (tests, server on the machine)", () => {
    expect(isInsecureServer("http://localhost:8008")).toBe(false);
  });
});

describe("release publishing (CI)", () => {
  const wf = () => readFileSync(join(process.cwd(), ".github/workflows/build.yml"), "utf8");
  /** Text of a job (up to the next job). */
  const job = (name) => {
    const parts = wf().split(/\n(?=  [a-z0-9-]+:\n)/);
    return parts.find((p) => p.startsWith(`  ${name}:\n`)) || "";
  };

  it("free plan: no artifact stored (500 MB quota exceeded by the installers and the coverage report)", () => {
    expect(wf()).not.toMatch(/upload-artifact|download-artifact/);
  });
  it("free plan: macOS / Windows builds only for a version tag or a manual run", () => {
    expect(job("build")).toMatch(/startsWith\(github\.ref, 'refs\/tags\/v'\) \|\| github\.event_name == 'workflow_dispatch'/);
    for (const j of ["audit", "tests", "e2e", "prepare-release", "build", "release"]) expect(job(j), j).toMatch(/timeout-minutes: \d+/);
  });
  it("macOS built on a runner GitHub acquires (Intel runners no longer were: the release stayed a draft), both architectures", () => {
    expect(job("build")).toMatch(/os: macos-15\n/);
    expect(job("build")).not.toMatch(/macos-latest/);
    expect(job("build")).toMatch(/--mac dmg zip --arm64 --x64/);
  });

  it("installers uploaded to the Release, SHA-256 checksums computed on files only, then published", () => {
    expect(job("build")).toContain("gh release upload");
    expect(job("release")).toMatch(/find \. -maxdepth 1 -type f/);
    expect(job("release")).toContain("--draft=false");
    expect(job("prepare-release")).toContain("--draft");
  });
  it("published without waiting for macOS (GitHub's macOS runners not acquired: 1.2.4 stayed a draft for days)", () => {
    expect(job("release")).toMatch(/if: \$\{\{ always\(\) && startsWith\(github\.ref, 'refs\/tags\/v'\) && needs\.prepare-release\.result == 'success' \}\}/);
    expect(job("release")).toMatch(/needs: \[prepare-release, build\]/);
    // but never without the Windows and Linux installers, and the notes say when the macOS files are missing
    for (const p of ["*-setup.exe", "*-portable.exe", "*-win.zip", "*.deb", "*.rpm", "*.AppImage", "*.tar.gz"]) expect(job("release")).toContain(`'${p}'`);
    expect(job("release")).toContain("macos-pending");
    expect(job("release").indexOf("installers present")).toBeLessThan(job("release").indexOf("--draft=false"));
  });
});

describe("accounts and sessions", () => {
  it("base64 encoding of large data (stack overflow on large blocks)", () => {
    const big = Uint8Array.from({ length: 300000 }, (_, i) => i & 255);
    expect(fromB64(toB64(big))).toEqual(big);
  });

});

describe("interface", () => {
  it("account colours: CSS variables given to el() are applied (filters and identity chip all had the default colour)", () => {
    const n = el("button", { style: { "--acc": "#be185d", color: "red" } });
    expect(n.style.getPropertyValue("--acc")).toBe("#be185d");
    expect(n.style.color).toBe("red");
  });
  it("smoothness: the differential update reuses nodes instead of rebuilding everything", () => {
    const box = el("div"), a = el("p"), b = el("p");
    reconcile(box, [a, b]);
    const spy = vi.spyOn(box, "insertBefore");
    reconcile(box, [a, b]);
    expect(spy).not.toHaveBeenCalled();
  });
  it("theme: the inputs of a custom dark area follow the text colour (white text on a white input)", async () => {
    vi.resetModules();
    localStorage.clear();
    document.body.innerHTML = '<nav class="navbar"></nav><aside class="sidebar"></aside><main id="main"></main><aside id="contextbar"></aside>';
    const t = await import("../../src/theme.js");
    t.applyTheme({ mode: "light", colors: { nav: "#2b2140" } });
    const nav = document.querySelector(".navbar");
    expect(nav.style.getPropertyValue("--text")).toBe("#e6e8eb");
    expect(nav.style.getPropertyValue("--bg-input")).not.toBe("#ffffff");
    expect(nav.style.getPropertyValue("--g-200")).toMatch(/rgba\(255,255,255/); // secondary buttons / labels
  });
});

describe("@room and power levels (review before 1.2.3)", () => {
  it("a user ID that starts with @room is not a notification of the whole room, nor \"@all-hands\"", () => {
    const codes = new Map();
    expect(prepareOutgoing("ask @room:example.org", codes)).toEqual({ text: "ask @room:example.org", roomMention: false });
    expect(prepareOutgoing("@all-hands at 10", codes)).toEqual({ text: "@all-hands at 10", roomMention: false });
    expect(prepareOutgoing("@room: the build is green", codes)).toEqual({ text: "@room: the build is green", roomMention: true });
    expect(prepareOutgoing("thanks @all!", codes)).toEqual({ text: "thanks @room!", roomMention: true });
  });
  it("levels written as text in old room versions are read (they were ignored: \"50\" counted as 0)", () => {
    const r = roomNotifyRights({ userId: "@a:x", roomVersion: "5", createSender: "@c:x",
      powerLevels: { users: { "@a:x": "50" }, users_default: "0", notifications: { room: "50" } } });
    expect(r).toMatchObject({ level: 50, required: 50, allowed: true, levelFrom: "users", requiredFrom: "room" });
    expect(roomNotifyRights({ userId: "@b:x", roomVersion: "5", createSender: "@c:x", powerLevels: { users_default: " 10 " } }))
      .toMatchObject({ level: 10, levelFrom: "users_default", allowed: false });
    expect(roomNotifyRights({ userId: "@b:x", roomVersion: "5", createSender: "@c:x", powerLevels: { users: { "@b:x": "high" } } }))
      .toMatchObject({ level: 0, levelFrom: "default" });
  });
});
