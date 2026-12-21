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
