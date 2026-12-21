// Saved messages: list kept in the profile, cleaned, one entry per message, most recent first
import { describe, it, expect } from "vitest";
import { normalizeSaved, isSaved, toggleSaved, removeSaved, MAX_SAVED } from "../../src/saved.js";

describe("saved messages", () => {
  it("the list read from the profile is cleaned", () => {
    const list = normalizeSaved({ items: [
      { roomId: "!a:x", eventId: "$1", ts: 10 }, { roomId: "!a:x", eventId: "$1", ts: 20 }, { roomId: "#alias:x", eventId: "$2", ts: 30 },
      { roomId: "!b", eventId: "nope", ts: 40 }, null, { roomId: "!b", eventId: "$3", ts: 50 }, { roomId: "!c:x", eventId: "$4" },
    ] });
    expect(list).toEqual([{ roomId: "!b", eventId: "$3", ts: 50 }, { roomId: "!a:x", eventId: "$1", ts: 10 }, { roomId: "!c:x", eventId: "$4", ts: 0 }]);
    expect(normalizeSaved(null)).toEqual([]);
    expect(normalizeSaved({ items: "x" })).toEqual([]);
  });
  it("saving puts the message first; saving it again removes it", () => {
    let list = toggleSaved([], "!a:x", "$1", 1);
    list = toggleSaved(list, "!b", "$2", 2);
    expect(list.map((i) => i.eventId)).toEqual(["$2", "$1"]);
    expect(isSaved(list, "$1")).toBe(true);
    list = toggleSaved(list, "!a:x", "$1", 3);
    expect(isSaved(list, "$1")).toBe(false);
    expect(removeSaved(list, "$2")).toEqual([]);
  });
  it("invalid identifiers are refused and the list is bounded", () => {
    expect(toggleSaved([], "room", "$1")).toEqual([]);
    expect(toggleSaved([], "!a:x", "1")).toEqual([]);
    let list = [];
    for (let i = 0; i < MAX_SAVED + 10; i++) list = toggleSaved(list, "!a:x", "$" + i, i);
    expect(list).toHaveLength(MAX_SAVED);
    expect(list[0].eventId).toBe("$" + (MAX_SAVED + 9));
  });
});
