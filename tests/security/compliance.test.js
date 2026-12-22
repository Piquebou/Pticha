// @vitest-environment node
// Repository compliance: secrets, personal data, banned terms, third-party services, licence, English-only sources
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (f) => readFileSync(join(ROOT, f), "utf8");
function files(dir, exts) {
  return readdirSync(join(ROOT, dir)).flatMap((f) => {
    const p = join(dir, f);
    return statSync(join(ROOT, p)).isDirectory() ? files(p, exts) : exts.some((e) => f.endsWith(e)) ? [p] : [];
  });
}
const PROJECT_FILES = ["main.js", "main-utils.js", "preload.js", "README.md", "SECURITY.md", "package.json", ...files("src", [".js"]), ...files("renderer", [".html", ".css"]), ...files(".github", [".yml"])];

/** Every tracked or new file of the repository, except binary files. */
const gitFiles = () => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).split("\n")
  .filter((f) => f && !/\.(png|ico|icns|woff2?)$/.test(f));

describe("repository compliance", () => {
  it("no mention of banned third-party products or services", () => {
    // encoded list: this test file must not contain the banned terms itself
    const [product, ...banned] = ["cm9ja2V0", "Z2lwaHk=", "dGlzY2hhdA=="].map((b) => Buffer.from(b, "base64").toString());
    // the first word alone is allowed (the emoji short name), never followed by "chat" in any spelling
    const productName = new RegExp(product + "[\\s._-]*chat");
    for (const f of gitFiles()) {
      const src = read(f).toLowerCase();
      expect(productName.test(src), `${f} contains a banned term`).toBe(false);
      for (const word of banned) expect(src.includes(word), `${f} contains a banned term`).toBe(false);
    }
  });
  it("the name is written in lowercase everywhere (\"pticha\"), except in the GitHub repository and website addresses", () => {
    // built from pieces: this file must not match itself
    const name = "ti" + "cha";
    const capitalised = new RegExp(`[A-Z]${name}|p[A-Z]${name.slice(1)}|${name.toUpperCase().replace(/^/, "P")}`, "i".slice(1));
    // the website address (GitHub Pages) is derived from the repository name
    const repo = "Piquebou/P" + name, site = "piquebou.github.io/P" + name, envVars = new RegExp("P" + name.toUpperCase() + "_E2E_[A-Z]+", "g");
    const found = [];
    for (const f of gitFiles()) {
      read(f).split("\n").forEach((line, i) => {
        if (capitalised.test(line.replaceAll(repo, "").replaceAll(site, "").replace(envVars, ""))) found.push(`${f}:${i + 1}`);
      });
    }
    expect(found).toEqual([]);
  });
  it("no secret or personal data in the code", () => {
    for (const f of PROJECT_FILES) {
      const src = read(f);
      expect(src, f).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|syt_[A-Za-z0-9]{10}|xox[bp]-[0-9A-Za-z]/);
      expect(src.toLowerCase(), f).not.toMatch(/hotmail|@gmail\.com/);
    }
  });
  it("no hard-coded third-party service (other than the user's Matrix server)", () => {
    for (const f of files("src", [".js"])) {
      const urls = [...read(f).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase());
      for (const host of urls) expect(["matrix.to", "127.0.0.1", "localhost", "example.com", "www.example.com", "auth.example.com"], `${f} → ${host}`).toContain(host);
    }
  });
  it("MIT licence declared", () => {
    expect(JSON.parse(read("package.json")).license).toBe("MIT");
    expect(read("LICENSE")).toMatch(/^MIT License/);
  });
  it("English only: French appears nowhere outside the translation files (locales/)", () => {
    // Every tracked or new file, except translations and binary files
    const list = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((f) => f && !f.startsWith("locales/") && f !== "package-lock.json" && !/\.(png|gif|jpe?g|webp|mp4|ico|icns|svg|woff2?)$/.test(f));
    // French letters and frequent French words (encoded: this file must not contain them itself)
    const letters = /[\u00e0\u00e2\u00e7\u00e8\u00e9\u00ea\u00eb\u00ee\u00ef\u00f4\u00f9\u00fb\u0153\u00ab\u00bb\u00c0\u00c7\u00c9\u00c8]/;
    const words = Buffer.from("bGVzIGRlcyB1bmUgYXZlYyBwb3VyIGRhbnMgc29udCBhdWN1biBmaWNoaWVyIHNhbG9uIHNhbnMgZXN0IGNlY2kgY2V0dGUgcXVpIG1haXM=", "base64").toString().split(" ");
    const wordRe = new RegExp(`(^|[^A-Za-z'-])(${words.join("|")})(?=[^A-Za-z'-]|$)`);   // "sans-serif" is not French
    const found = [];
    for (const f of list) {
      let text;
      try { text = read(f); } catch { continue; }
      text.split("\n").forEach((line, i) => { if (letters.test(line) || wordRe.test(line)) found.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`); });
    }
    expect(found).toEqual([]);
  });
});
