// "What's new": the notable changes of each version, shown once after an update (and from the account menu).
// The complete list of changes is CHANGELOG.md; only what users notice goes here, in their language.
// Each new version adds its entry at the top (a test checks that the current version has one).
import { t as T } from "./i18n.js";

/** Notable changes, newest version first: [version, () => [texts]] (texts translated when shown). */
const NOTES = [
  ["1.2.4", () => [
    T("Messages too long for Matrix are offered as a text file (.txt), which can be read in pticha."),
    T("What's new after each update, also in your account menu."),
  ]],
  ["1.2.3", () => [
    T("The rocket emoji :rocket:."),
    T("Administrators can turn off the new version notice for every user."),
    T("Security hardening; @room no longer triggered by a user ID that starts with @room."),
  ]],
  ["1.2.2", () => [
    T("Every emoji (1,870, flags and keycaps included), searched in your language, by category."),
    T("Text emoticons such as :) and :D become emojis."),
    T("A whole folder of images can be imported into a GIF pack."),
  ]],
  ["1.2.1", () => [
    T("A “Why?” link explains when you cannot notify the whole room."),
    T("The spaces bar can be hidden."),
  ]],
  ["1.2.0", () => [
    T("Spaces: a bar on the left, create spaces and add rooms to them."),
    T("Voice messages, saved messages and conversation export."),
    T("Requests to join a room, and room access settings."),
    T("Interface in German, Italian and Portuguese."),
  ]],
];

const parse = (v) => { const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(String(v || "")); return m ? m.slice(1).map(Number) : null; };
/** -1, 0 or 1 like a sort comparator; null when a version cannot be read. */
export function compareVersions(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

/** Versions that have notes. */
export const NOTED_VERSIONS = NOTES.map(([v]) => v);

/**
 * Notes of the versions after `last` up to `current` included, newest first: [{ version, items }].
 * last = null: only the current version (updated from a version that did not remember it).
 */
export function notesSince(last, current) {
  if (!parse(current)) return [];
  return NOTES.filter(([v]) => compareVersions(v, current) <= 0 && (last == null ? compareVersions(v, current) === 0 : compareVersions(v, last) > 0))
    .map(([version, items]) => ({ version, items: items() }));
}

/**
 * What to show at start-up, once the account is ready. lastSeen: version remembered at the previous start (null
 * when none); knownUser: the account was already used before (the welcome guide was seen).
 * Returns { notes, remember }: notes to show (possibly none) and the version to remember.
 */
export function startupNotes(lastSeen, current, knownUser) {
  if (!parse(current)) return { notes: [], remember: lastSeen };
  if (lastSeen == null) return { notes: knownUser ? notesSince(null, current) : [], remember: current };
  const cmp = compareVersions(current, lastSeen);
  return { notes: cmp === 1 ? notesSince(lastSeen, current) : [], remember: current };
}
