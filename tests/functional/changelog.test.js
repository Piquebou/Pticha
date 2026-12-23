// "What's new" after an update, and the change log of the repository
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compareVersions, notesSince, startupNotes, NOTED_VERSIONS } from "../../src/changelog.js";

const ROOT = process.cwd();
const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");

describe("versions", () => {
  it("compared number by number", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.2.3", "v1.2.3")).toBe(0);
    expect(compareVersions("1.2.3", "1.2.4")).toBe(-1);
    expect(compareVersions("garbage", "1.2.3")).toBeNull();
  });
});

describe("what's new", () => {
  it("the versions after the last one seen, up to the running one, newest first", () => {
    expect(notesSince("1.2.1", "1.2.4").map((n) => n.version)).toEqual(["1.2.4", "1.2.3", "1.2.2"]);
    expect(notesSince("1.2.4", "1.2.4")).toEqual([]);
    expect(notesSince("1.2.2", "1.2.3").map((n) => n.version)).toEqual(["1.2.3"]);
    expect(notesSince(null, "1.2.4").map((n) => n.version)).toEqual(["1.2.4"]);
    expect(notesSince("1.0.0", "nonsense")).toEqual([]);
    expect(notesSince("1.2.2", "1.2.3")[0].items.length).toBeGreaterThan(0);
  });
  it("at start-up: nothing on a first install, the new versions after an update, nothing after a downgrade", () => {
    expect(startupNotes(null, "1.2.4", false)).toEqual({ notes: [], remember: "1.2.4" });          // new user: welcome guide
    expect(startupNotes(null, "1.2.4", true).notes.map((n) => n.version)).toEqual(["1.2.4"]);       // from a version that did not remember it
    expect(startupNotes("1.2.2", "1.2.4", true).notes.map((n) => n.version)).toEqual(["1.2.4", "1.2.3"]);
    expect(startupNotes("1.2.4", "1.2.4", true)).toEqual({ notes: [], remember: "1.2.4" });
    expect(startupNotes("1.3.0", "1.2.4", true)).toEqual({ notes: [], remember: "1.2.4" });
    expect(startupNotes("1.2.2", "", true)).toEqual({ notes: [], remember: "1.2.2" });             // version unknown: nothing changes
  });
  it("versions newest first, without duplicates", () => {
    const sorted = [...NOTED_VERSIONS].sort((a, b) => compareVersions(b, a));
    expect(NOTED_VERSIONS).toEqual(sorted);
    expect(new Set(NOTED_VERSIONS).size).toBe(NOTED_VERSIONS.length);
  });
});

describe("release discipline", () => {
  it("the current version has its notes in the application and its section in CHANGELOG.md", () => {
    expect(NOTED_VERSIONS[0]).toBe(version);
    expect(changelog).toMatch(new RegExp(`^## ${version.replace(/\./g, "\\.")} — \\d{4}-\\d{2}-\\d{2}$`, "m"));
  });
  it("every version noted in the application is in CHANGELOG.md, whose sections go from the newest to the oldest", () => {
    const sections = [...changelog.matchAll(/^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/gm)].map((m) => m[1]);
    for (const v of NOTED_VERSIONS) expect(sections).toContain(v);
    expect(sections).toEqual([...sections].sort((a, b) => compareVersions(b, a)));
    expect(sections.at(-1)).toBe("1.0.0");
  });
});
