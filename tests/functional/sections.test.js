// Custom sections of the conversation list
import { describe, it, expect } from "vitest";
import { normalizeSections, sectionOf, addSection, renameSection, removeSection, moveSection, placeRoom, stepRoomInSection, orderedRooms } from "../../src/sections.js";

const base = () => normalizeSections({ sections: [{ id: "p", name: "Projects", rooms: ["!a", "!b", "!c"] }, { id: "c", name: "Clients", rooms: ["!d"] }] });

describe("custom sections", () => {
  it("profile data cleaned: unexpected format, duplicates, room in two sections, name too long", () => {
    expect(normalizeSections(null)).toEqual([]);
    expect(normalizeSections({ sections: "x" })).toEqual([]);
    const n = normalizeSections({ sections: [
      { id: "a", name: "A".repeat(100), rooms: ["!1", "!1", "not-a-room", 3] },
      { id: "a", name: "duplicate" }, { name: "no id" },
      { id: "b", name: "B", rooms: ["!1", "!2"] },
    ] });
    expect(n.map((x) => x.id)).toEqual(["a", "b"]);
    expect(n[0].name).toHaveLength(60);
    expect(n[0].rooms).toEqual(["!1"]);
    expect(n[1].rooms).toEqual(["!2"]);                        // !1 already in \"a\"
  });
  it("create, rename, delete, reorder sections", () => {
    let l = addSection(base(), "  Team  ", "e");
    expect(l.at(-1)).toEqual({ id: "e", name: "Team", rooms: [] });
    expect(addSection(l, "   ")).toBe(l);
    l = renameSection(l, "e", "Product team");
    expect(l.find((x) => x.id === "e").name).toBe("Product team");
    expect(moveSection(l, "e", -1).map((x) => x.id)).toEqual(["p", "e", "c"]);
    expect(moveSection(l, "p", -1)).toBe(l);
    expect(removeSection(l, "p").map((x) => x.id)).toEqual(["c", "e"]);
  });
  it("filing a room: a single section, chosen position, removal", () => {
    let l = placeRoom(base(), "!d", "p", "!b");
    expect(l[0].rooms).toEqual(["!a", "!d", "!b", "!c"]);
    expect(l[1].rooms).toEqual([]);
    expect(sectionOf(l, "!d").id).toBe("p");
    l = placeRoom(l, "!d", null);
    expect(sectionOf(l, "!d")).toBeNull();
    expect(placeRoom(base(), "!x", "c")[1].rooms).toEqual(["!d", "!x"]);   // at the end
  });
  it("moving a room up / down within its section", () => {
    expect(stepRoomInSection(base(), "!b", -1)[0].rooms).toEqual(["!b", "!a", "!c"]);
    expect(stepRoomInSection(base(), "!b", 1)[0].rooms).toEqual(["!a", "!c", "!b"]);
    expect(stepRoomInSection(base(), "!a", -1)[0].rooms).toEqual(["!a", "!b", "!c"]);
    expect(stepRoomInSection(base(), "!zz", 1)).toEqual(base());
  });
  it("display order: visible rooms only, in the chosen order", () => {
    expect(orderedRooms(base()[0], new Set(["!c", "!a"]))).toEqual(["!a", "!c"]);
  });
});
