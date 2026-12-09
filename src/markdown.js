// Chat-style Markdown: *bold*, _italic_, ~strikethrough~, `code`, ```blocks```, > quote, lists, links.
// Produces the HTML of the Matrix subset (org.matrix.custom.html).

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const URL_RE = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;

function inline(text, mentions) {
  // 1) protect inline code
  const codes = [];
  text = text.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  // 2) protect markdown links and bare URLs
  const links = [];
  text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => { links.push([t, u]); return `\u0001${links.length - 1}\u0001`; });
  text = text.replace(URL_RE, (u) => { links.push([u, u]); return `\u0001${links.length - 1}\u0001`; });
  // 3) mentions -> pills
  const pills = [];
  if (mentions) for (const [name, uid] of mentions) {
    if (!text.includes(name)) continue;
    text = text.split(name).join(`\u0002${pills.length}\u0002`);
    pills.push([name, uid]);
  }
  let h = esc(text);
  h = h.replace(/(^|[^\w*])\*\*(?=\S)([^*\n]*?\S)\*\*(?![\w*])/g, "$1<strong>$2</strong>");
  h = h.replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1<strong>$2</strong>");
  h = h.replace(/(^|[^\w_])__(?=\S)([^_\n]*?\S)__(?![\w_])/g, "$1<em>$2</em>");
  h = h.replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?![\w_])/g, "$1<em>$2</em>");
  h = h.replace(/(^|[^\w~])~~?(?=\S)([^~\n]*?\S)~~?(?![\w~])/g, "$1<del>$2</del>");
  h = h.replace(/\u0002(\d+)\u0002/g, (_, i) => `<a href="https://matrix.to/#/${esc(pills[i][1])}">${esc(pills[i][0])}</a>`);
  h = h.replace(/\u0001(\d+)\u0001/g, (_, i) => `<a href="${esc(links[i][1])}">${esc(links[i][0])}</a>`);
  h = h.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
  return h;
}

function blocks(text, mentions) {
  const lines = text.split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^>\s?/.test(l)) {
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${q.map((x) => inline(x, mentions)).join("<br>")}</blockquote>`);
      continue;
    }
    if (/^\s*[-*•]\s+/.test(l)) {
      const it = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) it.push(lines[i++].replace(/^\s*[-*•]\s+/, ""));
      out.push(`<ul>${it.map((x) => `<li>${inline(x, mentions)}</li>`).join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      const start = parseInt(l, 10);
      const it = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) it.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      out.push(`<ol${start !== 1 ? ` start="${start}"` : ""}>${it.map((x) => `<li>${inline(x, mentions)}</li>`).join("")}</ol>`);
      continue;
    }
    const m = l.match(/^(#{1,4})\s+(.*)$/);
    if (m) { out.push(`<h${m[1].length}>${inline(m[2], mentions)}</h${m[1].length}>`); i++; continue; }
    out.push(inline(l, mentions) + (i < lines.length - 1 && !/^(>|\s*[-*•]\s|\s*\d+[.)]\s|#{1,4}\s)/.test(lines[i + 1]) ? "<br>" : ""));
    i++;
  }
  return out.join("");
}

/**
 * Content of a ```…``` block: the language name is only recognised when it is alone on the first line AND followed
 * by code (```js⏎code⏎```). Otherwise everything is code — including ```text``` on a single line, whose first word
 * used to be taken for a language and disappeared.
 */
export function splitFence(inner) {
  const m = /^([\w+#.-]{1,20})[ \t]*\n([\s\S]*)$/.exec(inner);
  if (m && m[2].replace(/\n+$/, "").trim()) return { lang: m[1], code: m[2].replace(/\n$/, "") };
  return { lang: "", code: inner.replace(/^[ \t]*\n/, "").replace(/\n$/, "") };
}

/** Converts typed text to Matrix HTML. `mentions`: Map display name -> userId. */
export function toHtml(text, mentions) {
  const parts = [];
  const re = /```([\s\S]*?)```/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(blocks(text.slice(last, m.index).replace(/^\n|\n$/g, ""), mentions));
    const { lang, code } = splitFence(m[1]);
    parts.push(`<pre><code${lang ? ` class="language-${esc(lang.toLowerCase())}"` : ""}>${esc(code)}</code></pre>`);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(blocks(text.slice(last).replace(/^\n/, ""), mentions));
  return parts.filter(Boolean).join("");
}

/** True if the HTML adds something compared with the plain text. */
export function isFormatted(text, html) {
  return html !== esc(text).replace(/\n/g, "<br>");
}

/** True if a ``` code block is open and not yet closed before the cursor. */
export function insideOpenFence(textBeforeCursor) {
  return ((textBeforeCursor.match(/```/g) || []).length % 2) === 1;
}

/** Closes a code block left open (``` without a closing fence) so it renders as a code block. */
export function closeOpenFence(text) {
  return insideOpenFence(text) ? text.replace(/\n*$/, "") + "\n```" : text;
}
