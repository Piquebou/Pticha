// Spaces: children of a space in the specification's order, rooms of a space (sub-spaces included, cycles cut),
// spaces of the bar and their order
import { describe, it, expect } from "vitest";
import { spaceChildren, roomsInSpace, topLevelSpaces, orderSpaces, moveSpace, normalizeSpaceOrder } from "../../src/spaces.js";

const ev = (stateKey, content, ts = 0) => ({ stateKey, content, ts });
const tree = (map) => (id) => map[id] || [];

describe("spaceChildren", () => {
  it("keeps the children with servers to join through, in the specification's order", () => {
    const out = spaceChildren([
      ev("!c:x", { via: ["x"] }, 1), ev("!b:x", { via: ["x"], order: "b" }, 5), ev("!a:x", { via: ["x"], order: "a" }, 9),
      ev("!removed:x", {}, 0), ev("!novia:x", { via: [] }, 0), ev("#alias:x", { via: ["x"] }), ev("!d:x", { via: ["x"] }, 1),
    ]);
    expect(out.map((c) => c.id)).toEqual(["!a:x", "!b:x", "!c:x", "!d:x"]);       // order first, then date, then identifier
  });
  it('ignores an invalid order (too long or not printable ASCII) and reads "suggested"', () => {
    const out = spaceChildren([ev("!a:x", { via: ["x"], order: "\u00e9" }, 2), ev("!b:x", { via: ["x"], order: "z".repeat(51) }, 1), ev("!c:x", { via: ["x"], order: "m", suggested: true }, 3)]);
    expect(out.map((c) => c.id)).toEqual(["!c:x", "!b:x", "!a:x"]);
    expect(out[0].suggested).toBe(true);
    expect(spaceChildren(null)).toEqual([]);
  });
});

describe("roomsInSpace", () => {
  const spaces = new Set(["!S", "!sub", "!deep", "!loop"]);
  const isSpace = (id) => spaces.has(id);
  it("includes the rooms of sub-spaces, not the sub-spaces themselves", () => {
    const rooms = roomsInSpace("!S", tree({ "!S": ["!r1", "!sub"], "!sub": ["!r2", "!deep"], "!deep": ["!r3", "!r1"] }), isSpace);
    expect([...rooms].sort()).toEqual(["!r1", "!r2", "!r3"]);
  });
  it("a cycle between spaces does not loop", () => {
    const rooms = roomsInSpace("!S", tree({ "!S": ["!loop", "!r1"], "!loop": ["!S", "!r2"] }), isSpace);
    expect([...rooms].sort()).toEqual(["!r1", "!r2"]);
  });
  it("a very deep tree is cut", () => {
    const map = {}, all = new Set();
    for (let i = 0; i < 30; i++) { map["!s" + i] = ["!s" + (i + 1), "!r" + i]; all.add("!s" + i); }
    const rooms = roomsInSpace("!s0", tree(map), (id) => all.has(id) || id === "!s30");
    expect(rooms.size).toBeLessThan(30);
    expect(rooms.has("!r0")).toBe(true);
  });
  it("100 spaces and 1,000 rooms: computed fast", () => {
    const map = {}, all = new Set();
    // a company space with 99 team sub-spaces, 10 rooms each
    for (let s = 0; s < 100; s++) { all.add("!s" + s); map["!s" + s] = Array.from({ length: 10 }, (_, r) => `!r${s}-${r}`); }
    map["!s0"] = map["!s0"].concat(Array.from({ length: 99 }, (_, s) => "!s" + (s + 1)));
    const t = performance.now();
    const rooms = roomsInSpace("!s0", tree(map), (id) => all.has(id));
    expect(rooms.size).toBe(1000);
    expect(performance.now() - t).toBeLessThan(16);
  });
});

describe("topLevelSpaces", () => {
  it("hides the spaces that are inside another joined space", () => {
    expect(topLevelSpaces(["!A", "!B", "!C"], tree({ "!A": ["!B", "!room"], "!B": ["!x"] }))).toEqual(["!A", "!C"]);
  });
  it("a sub-space whose parent is not joined stays shown", () => {
    expect(topLevelSpaces(["!B"], tree({ "!A": ["!B"] }))).toEqual(["!B"]);
  });
  it("two spaces inside each other stay shown, a space below them is hidden", () => {
    expect(topLevelSpaces(["!A", "!B", "!C"], tree({ "!A": ["!B"], "!B": ["!A", "!C"] }))).toEqual(["!A", "!B"]);
  });
  it("a cycle below a top space is hidden", () => {
    expect(topLevelSpaces(["!T", "!A", "!B"], tree({ "!T": ["!A"], "!A": ["!B"], "!B": ["!A"] }))).toEqual(["!T"]);
  });
});

describe("order of the bar", () => {
  const names = { "!a": "Zeta", "!b": "alpha", "!c": "Beta" };
  it("order chosen by hand first, then by name", () => {
    expect(orderSpaces(["!a", "!b", "!c"], ["!c", "!gone"], (id) => names[id])).toEqual(["!c", "!b", "!a"]);
    expect(orderSpaces(["!a", "!b"], null, (id) => names[id])).toEqual(["!b", "!a"]);
  });
  it("moving a space before another one, or to the end", () => {
    expect(moveSpace(["!a", "!b", "!c"], "!c", "!a")).toEqual(["!c", "!a", "!b"]);
    expect(moveSpace(["!a", "!b", "!c"], "!a", null)).toEqual(["!b", "!c", "!a"]);
    expect(moveSpace(["!a", "!b"], "!a", "!unknown")).toEqual(["!b", "!a"]);
  });
  it("order read from the profile is cleaned", () => {
    expect(normalizeSpaceOrder({ order: ["!a", "!a", "#x", 3, "!b"] })).toEqual(["!a", "!b"]);
    expect(normalizeSpaceOrder({ order: "x" })).toEqual([]);
    expect(normalizeSpaceOrder(null)).toEqual([]);
  });
});
