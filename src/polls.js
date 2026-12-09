// Matrix polls (standard MSC3381 format, understood by Element): reading, creation, vote counting.
import { t as T, locale } from "./i18n.js";

export const POLL_START = ["m.poll.start", "org.matrix.msc3381.poll.start"];
export const POLL_RESPONSE = ["m.poll.response", "org.matrix.msc3381.poll.response"];
export const POLL_END = ["m.poll.end", "org.matrix.msc3381.poll.end"];
const DISCLOSED = ["m.poll.disclosed", "org.matrix.msc3381.poll.disclosed"];
const TEXT = ["m.text", "org.matrix.msc1767.text"];
export const MAX_ANSWERS = 20;
const MAX_LEN = 340;

export const isPollStart = (type) => POLL_START.includes(type);
const pick = (obj, keys) => { for (const k of keys) if (obj && obj[k] !== undefined) return obj[k]; return undefined; };
/** Text of an "m.text" block: a string, or a list of representations (plain text preferred). */
function textOf(block) {
  const t = pick(block, TEXT) ?? block?.body;
  if (typeof t === "string") return t;
  if (Array.isArray(t)) return String((t.find((x) => !x?.mimetype || x.mimetype === "text/plain") || t[0])?.body ?? "");
  return "";
}

/** Poll start content → { question, answers: [{ id, text }], disclosed, max } or null when invalid. */
export function parsePoll(content) {
  const p = pick(content, POLL_START);
  if (!p || typeof p !== "object") return null;
  const question = textOf(p.question).slice(0, MAX_LEN).trim();
  const seen = new Set();
  const answers = (Array.isArray(p.answers) ? p.answers : []).slice(0, MAX_ANSWERS)
    .map((a) => ({ id: typeof a?.id === "string" ? a.id : "", text: textOf(a).slice(0, MAX_LEN).trim() }))
    .filter((a) => a.id && a.text && !seen.has(a.id) && seen.add(a.id));
  if (!question || answers.length < 2) return null;
  const max = Math.max(1, Math.min(answers.length, Number.isInteger(p.max_selections) ? p.max_selections : 1));
  return { question, answers, disclosed: DISCLOSED.includes(p.kind) || p.kind === undefined, max };
}

/** Content of a new poll (with fallback text for clients that do not know polls). */
export function buildPoll(question, answers, { disclosed = true, multiple = false } = {}, makeId = (i) => "r" + i) {
  const q = String(question || "").trim().slice(0, MAX_LEN);
  const list = answers.map((a) => String(a || "").trim().slice(0, MAX_LEN)).filter(Boolean).slice(0, MAX_ANSWERS);
  if (!q) throw new Error(T("The question is required."));
  if (list.length < 2) throw new Error(T("At least two answers are required."));
  return {
    "m.poll.start": {
      question: { "m.text": q },
      kind: disclosed ? "m.poll.disclosed" : "m.poll.undisclosed",
      max_selections: multiple ? list.length : 1,
      answers: list.map((t, i) => ({ id: makeId(i), "m.text": t })),
    },
    "m.text": `${q}\n${list.map((t, i) => `${i + 1}. ${t}`).join("\n")}`,
  };
}

/** Response (vote) to a poll. */
export const buildResponse = (pollId, answerIds) => ({
  "m.relates_to": { rel_type: "m.reference", event_id: pollId },
  "m.poll.response": { answers: answerIds },
});
/** End of a poll. */
export const buildEnd = (pollId, text = T("The poll is closed.")) => ({
  "m.relates_to": { rel_type: "m.reference", event_id: pollId },
  "m.poll.end": {},
  "m.text": text,
});

/**
 * Count: each person's latest response counts; an invalid response (unknown answer, none,
 * or too many choices) = vote withdrawn; responses after the end are ignored.
 * responses = [{ sender, ts, answers }] → { counts: { id: n }, voters, mine: [ids] }
 */
export function tally(poll, responses, { endTs = Infinity, me = null } = {}) {
  const valid = new Set(poll.answers.map((a) => a.id));
  const latest = new Map();
  for (const r of [...responses].sort((a, b) => a.ts - b.ts)) {
    if (r.ts > endTs) continue;
    latest.set(r.sender, r.answers);
  }
  const counts = Object.fromEntries(poll.answers.map((a) => [a.id, 0]));
  let voters = 0, mine = [];
  for (const [sender, answers] of latest) {
    const ids = Array.isArray(answers) ? [...new Set(answers)] : [];
    const ok = ids.length >= 1 && ids.length <= poll.max && ids.every((id) => valid.has(id));
    if (!ok) continue;
    voters++;
    for (const id of ids) counts[id]++;
    if (sender === me) mine = ids;
  }
  return { counts, voters, mine };
}

/** Answers of a vote event → { answers } (stable or older format). */
export const responseAnswers = (content) => pick(content, POLL_RESPONSE)?.answers;
