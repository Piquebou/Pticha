// Message search: case- and accent-insensitive matching, snippet and highlighting.
// Security: everything is computed in memory; highlighting produces text segments (never HTML).

/** Normalised text: lower case, without accents or common ligatures. */
export function normalize(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0153/g, "oe").replace(/\u00e6/g, "ae").toLowerCase();
}

/** Search terms (normalised); text in double quotes counts as a single term. */
export function terms(query) {
  const out = [];
  for (const m of normalize(query).matchAll(/"([^"]+)"|(\S+)/g)) {
    const t = (m[1] ?? m[2]).trim();
    if (t) out.push(t);
  }
  return out;
}

/** Are all terms present? (at least 2 characters in total) */
export function matches(text, query) {
  const ts = terms(query);
  if (!ts.length || ts.join("").length < 2) return false;
  const n = normalize(text);
  return ts.every((t) => n.includes(t));
}

/**
 * Splits a text into { text, hit } segments according to the terms found.
 * Normalisation keeps the length character by character for common accented letters;
 * otherwise (rare), the text is returned without highlighting.
 */
export function highlight(text, query) {
  const src = String(text || "");
  const ts = terms(query);
  const n = normalize(src);
  if (!ts.length || n.length !== src.length) return [{ text: src, hit: false }];
  const marks = new Array(src.length).fill(false);
  for (const t of ts) {
    for (let i = n.indexOf(t); i !== -1; i = n.indexOf(t, i + t.length)) marks.fill(true, i, i + t.length);
  }
  const out = [];
  for (let i = 0; i < src.length;) {
    let j = i;
    while (j < src.length && marks[j] === marks[i]) j++;
    out.push({ text: src.slice(i, j), hit: marks[i] });
    i = j;
  }
  return out;
}

/** Snippet of a long text, centred on the first term found. */
export function snippet(text, query, radius = 80) {
  const src = String(text || "").replace(/\s+/g, " ").trim();
  if (src.length <= radius * 2) return src;
  const n = normalize(src);
  const first = terms(query).map((t) => n.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, first - radius), end = Math.min(src.length, first + radius);
  return (start > 0 ? "…" : "") + src.slice(start, end) + (end < src.length ? "…" : "");
}
