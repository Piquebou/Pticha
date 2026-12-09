// Message search: matching, snippet, highlighting
import { describe, it, expect } from "vitest";
import { normalize, terms, matches, highlight, snippet } from "../../src/search.js";

describe("message search", () => {
  it("case- and accent-insensitive (\u00e9, \u00e8, \u00e7, \u0153…)", () => {
    expect(normalize("R\u00e9union \u00c0 No\u00ebl, c\u0153ur")).toBe("reunion a noel, coeur");
    expect(matches("Caf\u00e9 meeting", "CAFE")).toBe(true);
    expect(matches("The c\u0153ur of it", "coeur")).toBe(true);
  });
  it("every word must be present; quoted text = a single term", () => {
    expect(terms('budget "steering committee"')).toEqual(["budget", "steering committee"]);
    expect(matches("The budget of the steering committee", 'budget "steering committee"')).toBe(true);
    expect(matches("The budget of the committee", 'budget "steering committee"')).toBe(false);
    expect(matches("budget approved", "budget meeting")).toBe(false);
  });
  it("search too short or empty: no result", () => {
    expect(matches("abc", "a")).toBe(false);
    expect(matches("abc", "   ")).toBe(false);
    expect(matches("abc", '""')).toBe(false);
  });
  it("highlighting as text segments (no HTML interpreted)", () => {
    expect(highlight("R\u00e9union <b>tomorrow</b>", "reunion")).toEqual([{ text: "R\u00e9union", hit: true }, { text: " <b>tomorrow</b>", hit: false }]);
    expect(highlight("aaa", "a").every((x) => x.hit)).toBe(true);
    expect(highlight("text", "")).toEqual([{ text: "text", hit: false }]);
  });
  it("snippet centred on the matched term", () => {
    const long = "x".repeat(300) + " keyword " + "y".repeat(300);
    const sn = snippet(long, "keyword", 20);
    expect(sn).toMatch(/^…x+ keyword y+…$/);
    expect(sn.length).toBeLessThan(50);
    expect(snippet("short", "x")).toBe("short");
  });
});
