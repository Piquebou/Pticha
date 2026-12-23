import { describe, it, expect } from "vitest";
import { isInsecureServer, prepareOutgoing, matrixToTarget, matrixToVia, aggregateUnread, badgeLabel, chooseOwner, stripeGradient, normalizeUserId, normalizeRoomAddress } from "../../src/logic.js";

describe("isInsecureServer", () => {
  it("HTTPS or local machine: no warning", () => {
    expect(isInsecureServer("https://matrix.example.com")).toBe(false);
    expect(isInsecureServer("http://localhost:8008")).toBe(false);
    expect(isInsecureServer("http://127.0.0.1:8008")).toBe(false);
    expect(isInsecureServer("http://[::1]:8008")).toBe(false);
  });
  it("HTTP to a remote server: warning", () => {
    expect(isInsecureServer("http://matrix.example.com")).toBe(true);
  });
  it("invalid address: no warning (the error is handled elsewhere)", () => {
    expect(isInsecureServer("not a url")).toBe(false);
  });
});

describe("prepareOutgoing", () => {
  const codes = new Map([["joy", "😂"], ["thumbsup", "👍"]]);
  it("replaces known shortcodes, leaves the others", () => {
    expect(prepareOutgoing("great :joy: :unknown:", codes)).toEqual({ text: "great 😂 :unknown:", roomMention: false });
    expect(prepareOutgoing(":THUMBSUP:", codes).text).toBe("👍");
  });
  it("@all, @here and @room become a room mention", () => {
    expect(prepareOutgoing("@all meeting", codes)).toEqual({ text: "@room meeting", roomMention: true });
    expect(prepareOutgoing("hello @here", codes)).toEqual({ text: "hello @room", roomMention: true });
    expect(prepareOutgoing("@room", codes).roomMention).toBe(true);
  });
  it("leaves e-mail addresses and words containing all alone", () => {
    expect(prepareOutgoing("contact@all.fr and @allison", codes)).toEqual({ text: "contact@all.fr and @allison", roomMention: false });
  });
});

describe("matrixToVia", () => {
  it("reads the servers of a matrix.to link, without duplicates, at most 5", () => {
    expect(matrixToVia("https://matrix.to/#/#room:a.org?via=a.org&via=b.org:8448&via=a.org")).toEqual(["a.org", "b.org:8448"]);
    expect(matrixToVia("https://matrix.to/#/!id:a.org/$ev?via=" + Array.from({ length: 8 }, (_, i) => "s" + i + ".org").join("&via="))).toHaveLength(5);
    expect(matrixToVia("https://matrix.to/#/!id:a.org?via=[::1]:8448")).toEqual(["[::1]:8448"]);
  });
  it("ignores invalid server names and links without servers", () => {
    expect(matrixToVia("https://matrix.to/#/#room:a.org?via=evil.org/path&via=a%20b&via=")).toEqual([]);
    expect(matrixToVia("https://matrix.to/#/#room:a.org")).toEqual([]);
    expect(matrixToVia(null)).toEqual([]);
  });
});

describe("matrixToTarget", () => {
  it("reads matrix.to links (encoded or not)", () => {
    expect(matrixToTarget("https://matrix.to/#/@bob:example.com")).toBe("@bob:example.com");
    expect(matrixToTarget("https://matrix.to/#/%40bob%3Aexample.com")).toBe("@bob:example.com");
    expect(matrixToTarget("https://matrix.to/#/%23general%3Aexample.com")).toBe("#general:example.com");
    expect(matrixToTarget("https://matrix.to/#/!abc:example.com/$event")).toBe("!abc:example.com");
  });
  it("ignores other links", () => {
    expect(matrixToTarget("https://example.com/#/@bob")).toBeNull();
    expect(matrixToTarget(null)).toBeNull();
    expect(matrixToTarget("https://matrix.to/#/%E0%A4%A")).toBeNull();
  });
});

describe("unread counters", () => {
  it("aggregateUnread adds up and detects mentions", () => {
    expect(aggregateUnread([])).toEqual({ total: 0, hl: false });
    expect(aggregateUnread([{ total: 3, highlight: 0 }, { total: 2, highlight: 1 }, {}])).toEqual({ total: 5, hl: true });
  });
  it("badgeLabel", () => {
    expect(badgeLabel(0)).toBe("");
    expect(badgeLabel(7)).toBe("7");
    expect(badgeLabel(7, true)).toBe("@7");
    expect(badgeLabel(150)).toBe("99+");
    expect(badgeLabel(150, true)).toBe("@99+");
  });
});

describe("chooseOwner — account of a shared room", () => {
  it("keeps the preferred account when it is a member", () => {
    expect(chooseOwner("b", ["a", "b"])).toBe("b");
  });
  it("otherwise the first member account", () => {
    expect(chooseOwner("z", ["a", "b"])).toBe("a");
    expect(chooseOwner(undefined, ["a"])).toBe("a");
  });
  it("no member account", () => {
    expect(chooseOwner("a", [])).toBeNull();
  });
});

describe("stripeGradient — colour stripe", () => {
  it("one colour or several equal bands", () => {
    expect(stripeGradient([])).toBe("");
    expect(stripeGradient(["#111111"])).toBe("linear-gradient(#111111 0% 100%)");
    expect(stripeGradient(["#111111", "#222222"])).toBe("linear-gradient(#111111 0% 50%,#222222 50% 100%)");
  });
});

describe("input normalisation", () => {
  it("user IDs", () => {
    expect(normalizeUserId("alice", "example.com")).toBe("@alice:example.com");
    expect(normalizeUserId(" @alice ", "example.com")).toBe("@alice:example.com");
    expect(normalizeUserId("@alice:other.org", "example.com")).toBe("@alice:other.org");
    expect(normalizeUserId("", "example.com")).toBe("");
  });
  it("room addresses", () => {
    expect(normalizeRoomAddress("general", "example.com")).toBe("#general:example.com");
    expect(normalizeRoomAddress("#general:other.org", "example.com")).toBe("#general:other.org");
    expect(normalizeRoomAddress("!abc:example.com", "x")).toBe("!abc:example.com");
    // room version 12: the room ID has no server, nothing is added
    expect(normalizeRoomAddress("!n7n6N8frkgW_bcZS2i4HzPa0XSeDqJM04h9laDRvCWM", "example.com")).toBe("!n7n6N8frkgW_bcZS2i4HzPa0XSeDqJM04h9laDRvCWM");
    expect(normalizeRoomAddress("  ", "x")).toBe("");
  });
});

describe("notifications according to status", () => {
  it("\"Busy\" mutes notifications, except a direct mention or a direct message; other statuses do not", async () => {
    const { notificationsMuted } = await import("../../src/logic.js");
    expect(notificationsMuted("busy")).toBe(true);
    expect(notificationsMuted("busy", { directMention: true })).toBe(false);
    expect(notificationsMuted("busy", { directMessage: true })).toBe(false);
    for (const p of ["online", "away", "offline", null, undefined]) expect(notificationsMuted(p)).toBe(false);
  });
});

describe("isDirectMention", () => {
  const me = "@alice:example.com";
  it("explicit Matrix mentions (m.mentions): only the user list counts", async () => {
    const { isDirectMention: d } = await import("../../src/logic.js");
    expect(d({ body: "look", "m.mentions": { user_ids: [me] } }, me)).toBe(true);
    expect(d({ body: "@all meeting", "m.mentions": { room: true } }, me, "Alice")).toBe(false);          // @all / @room: not direct
    expect(d({ body: "Alice", "m.mentions": {} }, me, "Alice")).toBe(false);                             // m.mentions is authoritative
    expect(d({ body: "x", "m.mentions": { user_ids: ["@bob:example.com"] } }, me)).toBe(false);
  });
  it("older clients: ID, matrix.to link or display name (whole word)", async () => {
    const { isDirectMention: d } = await import("../../src/logic.js");
    expect(d({ body: "cc @alice:example.com" }, me)).toBe(true);
    expect(d({ body: "A", formatted_body: '<a href="https://matrix.to/#/%40alice%3Aexample.com">A</a>' }, me)).toBe(true);
    expect(d({ body: "hi alice!" }, me, "Alice")).toBe(true);
    expect(d({ body: "Alicette" }, me, "Alice")).toBe(false);
    expect(d({ body: "a b" }, me, "a")).toBe(false);                                                    // name too short, ignored
    expect(d({ body: "x (y)" }, me, "(y)")).toBe(true);                                                  // special characters escaped
    expect(d(null, me)).toBe(false);
    expect(d({ body: "x" }, "")).toBe(false);
  });
});

import { roomNotifyRights, isHydraVersion } from "../../src/logic.js";
describe("roomNotifyRights (who may use @room)", () => {
  const pl = (extra) => ({ users: { "@admin:x": 100 }, users_default: 0, ...extra });
  it("level from the users list, otherwise users_default; required: notifications.room or 50", () => {
    expect(roomNotifyRights({ userId: "@admin:x", roomVersion: "10", createSender: "@admin:x", powerLevels: pl() })).toMatchObject({ level: 100, required: 50, allowed: true, levelFrom: "users", requiredFrom: "default" });
    expect(roomNotifyRights({ userId: "@bob:x", roomVersion: "10", createSender: "@admin:x", powerLevels: pl() })).toMatchObject({ level: 0, allowed: false, levelFrom: "users_default" });
    expect(roomNotifyRights({ userId: "@bob:x", roomVersion: "10", createSender: "@admin:x", powerLevels: pl({ notifications: { room: 0 } }) })).toMatchObject({ allowed: true, requiredFrom: "room" });
  });
  it("room version 12: the creators have no limit even if they are not listed", () => {
    for (const v of ["12", "org.matrix.hydra.11"]) {
      const r = roomNotifyRights({ userId: "@me:x", roomVersion: v, createSender: "@me:x", powerLevels: pl({ notifications: { room: 100 } }) });
      expect(r).toMatchObject({ level: Infinity, allowed: true, levelFrom: "creator" });
    }
    expect(roomNotifyRights({ userId: "@co:x", roomVersion: "12", createSender: "@me:x", additionalCreators: ["@co:x"], powerLevels: pl() }).allowed).toBe(true);
    // before version 12, the creator is not special when the power levels exist
    expect(roomNotifyRights({ userId: "@me:x", roomVersion: "11", createSender: "@me:x", powerLevels: pl() }).allowed).toBe(false);
  });
  it("no power levels event: the creator has 100, the others 0", () => {
    expect(roomNotifyRights({ userId: "@me:x", roomVersion: "10", createSender: "@me:x" })).toMatchObject({ level: 100, allowed: true, levelFrom: "no-power-levels" });
    expect(roomNotifyRights({ userId: "@bob:x", roomVersion: "10", createSender: "@me:x" }).allowed).toBe(false);
  });
  it("room versions with unlimited creators", () => {
    expect(isHydraVersion("12")).toBe(true);
    expect(isHydraVersion("13")).toBe(true);
    expect(isHydraVersion("11")).toBe(false);
    expect(isHydraVersion("1")).toBe(false);
    expect(isHydraVersion(undefined)).toBe(false);
  });
});

import { replaceEmoticons, EMOTICONS } from "../../src/logic.js";
describe("emoticons turned into emojis", () => {
  it("emoticons written alone", () => {
    expect(replaceEmoticons(":) thanks ;) :D")).toBe("\u{1F642} thanks \u{1F609} \u{1F600}");
    expect(replaceEmoticons("ok :-( and :P <3")).toBe("ok \u{1F641} and \u{1F61B} \u2764\ufe0f");
    expect(replaceEmoticons("see you :)!")).toBe("see you \u{1F642}!");                         // before a final punctuation mark
    expect(replaceEmoticons("line one :)\nline two ^^")).toBe("line one \u{1F642}\nline two \u{1F60A}");
    expect(replaceEmoticons(">:( -_- </3")).toBe("\u{1F620} \u{1F611} \u{1F494}");
  });
  it("nothing inside words, times, addresses, brackets or code", () => {
    for (const t of ["meeting at 12:30", "see http://example.com/a:b", "(see above :))", "a:)b", "Note:D-day", "x:Dy",
      "`:)` and ```\n:D\n```", "C:/Windows", "ratio 3:2", "B)"]) expect(replaceEmoticons(t), t).toBe(t);
  });
  it("prepareOutgoing: only when the option is on", () => {
    expect(prepareOutgoing("hi :)", new Map()).text).toBe("hi :)");
    expect(prepareOutgoing("hi :) :joy:", new Map([["joy", "\u{1F602}"]]), { emoticons: true }).text).toBe("hi \u{1F642} \u{1F602}");
    expect(Object.keys(EMOTICONS).length).toBeGreaterThan(30);
  });
});

import { MAX_EVENT_BYTES, estimatedEventBytes, isTooLargeForMessage, isTextTooLarge, longMessageFileName } from "../../src/logic.js";
describe("messages too long for Matrix (offered as a .txt file)", () => {
  const msg = (body) => ({ msgtype: "m.text", body });
  it("a normal message fits; 70,000 characters do not", () => {
    expect(isTooLargeForMessage(msg("hello"))).toBe(false);
    expect(isTooLargeForMessage(msg("a".repeat(70000)))).toBe(true);
    expect(MAX_EVENT_BYTES).toBe(65536);
  });
  it("the size is counted in UTF-8 bytes, not in characters", () => {
    expect(estimatedEventBytes(msg("\u03a9"))).toBe(estimatedEventBytes(msg("o")) + 1);
    expect(isTooLargeForMessage(msg("€".repeat(25000)))).toBe(true);     // 25,000 characters, 75,000 bytes
    expect(isTooLargeForMessage(msg("e".repeat(25000)))).toBe(false);
  });
  it("encryption makes the event about a third larger: the limit comes sooner", () => {
    const text = "a".repeat(55000);
    expect(isTooLargeForMessage(msg(text), false)).toBe(false);
    expect(isTooLargeForMessage(msg(text), true)).toBe(true);
    expect(estimatedEventBytes(msg(text), true)).toBeGreaterThan(estimatedEventBytes(msg(text), false) * 1.3);
  });
  it("the formatted copy counts too", () => {
    const text = "a".repeat(40000);
    expect(isTooLargeForMessage(msg(text))).toBe(false);
    expect(isTooLargeForMessage({ ...msg(text), format: "org.matrix.custom.html", formatted_body: text })).toBe(true);
  });
  it("check while typing (text alone)", () => {
    expect(isTextTooLarge("short")).toBe(false);
    expect(isTextTooLarge("a".repeat(40000))).toBe(false);
    expect(isTextTooLarge("a".repeat(70000))).toBe(true);
    expect(isTextTooLarge("a".repeat(50000), true)).toBe(true);
  });
  it("file name: date and time, letters, digits and dashes only", () => {
    expect(longMessageFileName(new Date(2026, 11, 3, 9, 5))).toBe("message-2026-12-03-0905.txt");
    expect(longMessageFileName()).toMatch(/^message-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/);
  });
});
