// @vitest-environment node
// Bundled colour emoji font: unicode ranges of the two families
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { formatRanges, keepCodePoints, isDefaultEmoji, outsideLatin1, emojiFontCss } from "../../scripts/emojifont.mjs";

describe("emoji font", () => {
  it("unicode ranges: merged, written", () => {
    expect(formatRanges([[5, 6], [1, 2], [3, 3], [4, 4], [10, 10], [9, 8]])).toBe("U+1-6, U+a");   // adjacent ranges merged, empty one dropped
    expect(keepCodePoints(0x20, 0x2a, (cp) => cp !== 0x25)).toEqual([[0x20, 0x24], [0x26, 0x2a]]);
  });
  it("text family: emojis by default and sequence pieces only — never space, digits, #, *, ©, ™, ❤ without a selector", () => {
    for (const c of ["😀", "👍", "🇫", "‍", "️", "⃣", "🏽", "⌚"]) expect(isDefaultEmoji(c.codePointAt(0)), c).toBe(true);
    for (const c of [" ", "0", "#", "*", "©", "™", "❤", "☀", "a", "\u00e9", "—"]) expect(isDefaultEmoji(c.codePointAt(0)), c).toBe(false);
  });
  it("full family: everything but Latin-1 (counts and spaces keep the text font), © and ® included", () => {
    expect([0x20, 0x31, 0x23, 0xe9].some(outsideLatin1)).toBe(false);
    expect([0xa9, 0xae, 0x2764, 0x1f600].every(outsideLatin1)).toBe(true);
  });
  it("CSS: two families from the font file next to the CSS; the text family excludes ASCII", () => {
    const css = emojiFontCss("twemoji.woff2");
    const ranges = (family) => new RegExp(`font-family:"${family}";[^}]*src:url\\(\\./twemoji\\.woff2\\) format\\("woff2"\\);unicode-range:([^}]+)}`).exec(css)?.[1];
    const text = ranges("pticha Emoji"), full = ranges("pticha Emoji Full");
    const covers = (list, cp) => list.split(", ").some((r) => { const [a, b = a] = r.slice(2).split("-"); return cp >= parseInt(a, 16) && cp <= parseInt(b, 16); });
    for (const c of ["😀", "👍", "🎉", "\u200d", "\ufe0f"]) expect(covers(text, c.codePointAt(0)), c).toBe(true);
    for (const c of [" ", "0", "#", "*", "©", "™", "❤", "a"]) expect(covers(text, c.codePointAt(0)), c).toBe(false);
    expect(full).toBe("U+a9, U+ae, U+100-10ffff");
  });
  it("the bundled font is COLR / CPAL (drawn in colour by Chromium), not OpenType-SVG (drawn empty by Chromium)", () => {
    const d = readFileSync("node_modules/twemoji-colr-font/twemoji.woff2");
    expect(d.subarray(0, 4).toString("latin1")).toBe("wOF2");
    // WOFF2 table directory: flags byte (known tag index or 0x3f + 4-byte tag), then variable-length sizes
    const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix"];
    const b128 = (p) => { let v = 0; for (;;) { const c = d[p++]; v = v * 128 + (c & 0x7f); if (!(c & 0x80)) return p; } };
    let pos = 48;
    const tags = [];
    for (let n = d.readUInt16BE(12); n > 0; n--) {
      const flags = d[pos++];
      const tag = (flags & 0x3f) === 0x3f ? d.subarray(pos, (pos += 4)).toString("latin1") : KNOWN[flags & 0x3f];
      pos = b128(pos);
      const transformed = (flags >> 6) & 3;
      if ((tag === "glyf" || tag === "loca") ? transformed === 0 : transformed !== 0) pos = b128(pos);
      tags.push(tag);
    }
    expect(tags).toEqual(expect.arrayContaining(["COLR", "CPAL", "cmap"]));
    expect(tags).not.toContain("SVG ");
  });
});
