// Compliance: no interface colour is copied as is from a third-party product palette.
// pticha's palette is its own (derived and shifted); only the fingerprints of colours to avoid are stored here.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const AVOID = new Set(["29216e876933b64d", "a4ef6354327d0077", "8555cfc440ed3d18", "88dde5d3135c1c49", "d35d81201ed55603", "2834d1fadda681bc", "f5cab477bcc975ef", "fd146ab566d24c7b", "f50728f99155020d", "d45ca0b727681f37", "64b1140ee6a4b635", "44eaa12de6e7769b", "a7740ed29ba5788d", "a440dfc61861e4fc", "2481d3cf8e092c04", "dcf3ce2acabfb874", "d1dd2381183a2302", "c54a4857de5b0a7d", "b8fe2799e151e690", "1560e4dc613e227e", "c5f9446dc7a33823", "edfc329180296477", "30a50ee451ba60a5", "b453d71245214265", "6f78920f670450e9", "fc643595ab8a9a7f", "2c7224dd69c9f645", "672de84f5a30864d", "0f4e1fc817029d10", "e894f0c190e11364", "948cfd89a8021319", "13b028b8c0eb6e64", "944e59260ccdb2fa", "11821cb632e6b4c5", "ba227f80da0e6adb", "38595fa9b3775a9d", "ac63a2fe74bb9668", "c6b7f242e32e3d88", "25ea214ef9ee02c0", "74de726090dee622", "1a36a9dca796f2ac", "81e874f029c4ef10", "ab1eefc090dfb116", "d85542b0a576f237", "66c735e4dc205b15", "ee33f90c3f049a68", "e5bdb00819735d27", "a2cca6fe0d161c43", "e078c2c0712827eb", "1a09ffb5f2ccc4a9", "bcb6d84da483ea68", "77962f15f4ab5a81", "c7568706a384fb43", "32141627a4d1252d", "b847068e97ac62eb", "9b38990a9fa43c78", "0b08ce7f512cdc46", "4ddef25ff3b0eb9d", "b6b6eba043d049fe", "63ae82ebc0360eb1", "6ddc55d88af291b3", "05de571392840894", "5adeb0884d8d6ab0", "68b4bad6ad014025", "1284170368b22b8d", "299c3122b0dfaf3c", "f5c8bacea9d8acef", "0058cbd4d90eb915", "f13822e663e520e1"]);
const root = process.cwd();
const files = ["renderer/styles.css", "renderer/hljs.css", "renderer/index.html", "main.js",
  ...readdirSync(join(root, "src")).filter((f) => f.endsWith(".js")).map((f) => "src/" + f)];
const digest = (c) => createHash("sha256").update(c).digest("hex").slice(0, 16);

describe("pticha's own palette", () => {
  it("no colour identical to a third-party product palette (except pure white and black)", () => {
    const found = [];
    for (const f of files) {
      for (const c of readFileSync(join(root, f), "utf8").match(/#[0-9a-fA-F]{6}\b/g) || []) {
        if (AVOID.has(digest(c.toLowerCase()))) found.push(`${f}: ${c}`);
      }
    }
    expect(found).toEqual([]);
  });
});
