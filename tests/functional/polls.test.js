// Matrix polls: format, creation, vote counting
import { describe, it, expect } from "vitest";
import { parsePoll, buildPoll, buildResponse, buildEnd, tally, responseAnswers, isPollStart } from "../../src/polls.js";

const ids = (i) => "a" + i;
const poll = parsePoll(buildPoll("Which date?", ["Monday", "Tuesday", "Thursday"], { disclosed: true }, ids));

describe("polls: format", () => {
  it("creation: standard format + fallback text; reading the stable and the older format", () => {
    const c = buildPoll("  Which date?  ", ["Monday", " ", "Tuesday"], { multiple: true }, ids);
    expect(c["m.poll.start"]).toMatchObject({ kind: "m.poll.disclosed", max_selections: 2, question: { "m.text": "Which date?" } });
    expect(c["m.text"]).toBe("Which date?\n1. Monday\n2. Tuesday");
    expect(poll).toEqual({ question: "Which date?", answers: [{ id: "a0", text: "Monday" }, { id: "a1", text: "Tuesday" }, { id: "a2", text: "Thursday" }], disclosed: true, max: 1 });
    const legacy = { "org.matrix.msc3381.poll.start": { question: { "org.matrix.msc1767.text": "Q?" }, kind: "org.matrix.msc3381.poll.undisclosed", max_selections: 1,
      answers: [{ id: "x", "org.matrix.msc1767.text": "Yes" }, { id: "y", "org.matrix.msc1767.text": [{ mimetype: "text/html", body: "<b>No</b>" }, { body: "No" }] }] } };
    expect(parsePoll(legacy)).toEqual({ question: "Q?", answers: [{ id: "x", text: "Yes" }, { id: "y", text: "No" }], disclosed: false, max: 1 });
    expect(isPollStart("org.matrix.msc3381.poll.start") && isPollStart("m.poll.start") && !isPollStart("m.room.message")).toBe(true);
  });
  it("invalid poll ignored: no question, fewer than 2 answers, duplicate IDs", () => {
    expect(parsePoll({})).toBeNull();
    expect(parsePoll({ "m.poll.start": { question: { "m.text": "" }, answers: [{ id: "a", "m.text": "x" }, { id: "b", "m.text": "y" }] } })).toBeNull();
    expect(parsePoll({ "m.poll.start": { question: { "m.text": "Q" }, answers: [{ id: "a", "m.text": "x" }, { id: "a", "m.text": "y" }] } })).toBeNull();
    expect(() => buildPoll("", ["a", "b"])).toThrow(/question/);
    expect(() => buildPoll("Q", ["a"])).toThrow(/two answers/);
  });
  it("vote and closing: reference relation to the poll", () => {
    expect(buildResponse("$p", ["a1"])).toEqual({ "m.relates_to": { rel_type: "m.reference", event_id: "$p" }, "m.poll.response": { answers: ["a1"] } });
    expect(responseAnswers({ "org.matrix.msc3381.poll.response": { answers: ["x"] } })).toEqual(["x"]);
    expect(buildEnd("$p")["m.relates_to"].event_id).toBe("$p");
  });
});

describe("polls: counting", () => {
  const r = (sender, ts, answers) => ({ sender, ts, answers });
  it("each person's last answer counts", () => {
    const t = tally(poll, [r("@a", 1, ["a0"]), r("@b", 2, ["a1"]), r("@a", 3, ["a2"])], { me: "@a" });
    expect(t).toEqual({ counts: { a0: 0, a1: 1, a2: 1 }, voters: 2, mine: ["a2"] });
  });
  it("invalid or empty answer = vote withdrawn; too many choices refused", () => {
    const t = tally(poll, [r("@a", 1, ["a0"]), r("@a", 2, []), r("@b", 3, ["zz"]), r("@c", 4, ["a0", "a1"]), r("@d", 5, null)]);
    expect(t.voters).toBe(0);
    const multi = { ...poll, max: 2 };
    expect(tally(multi, [r("@c", 4, ["a0", "a1"])]).counts).toEqual({ a0: 1, a1: 1, a2: 0 });
  });
  it("answers received after closing are ignored", () => {
    const t = tally(poll, [r("@a", 1, ["a0"]), r("@b", 20, ["a1"]), r("@a", 30, ["a2"])], { endTs: 10 });
    expect(t.counts).toEqual({ a0: 1, a1: 0, a2: 0 });
  });
});
