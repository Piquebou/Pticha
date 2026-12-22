// Export of a conversation: readable HTML page (no script, nothing loaded from outside) or JSON.
// Pure functions: the application gives the messages already decrypted and their HTML already filtered.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** File name: "pticha-<room>-<date>.<ext>", only letters, digits and dashes. */
export function exportFileName(roomName, date, ext) {
  const slug = String(roomName || "conversation").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "conversation";
  return `pticha-${slug}-${date.toISOString().slice(0, 10)}.${ext}`;
}

/**
 * Readable page. meta: { room, exportedAt, exportedBy, encrypted, labels }; items: [{ id, sender, senderName, ts, time,
 * day, html | text, attachment, thread, edited }] in chronological order. `html` must already be filtered
 * (the page forbids scripts and outside content anyway).
 */
export function exportHtml(meta, items) {
  const L = meta.labels;
  const rows = [];
  let lastDay = null;
  for (const it of items) {
    if (it.day !== lastDay) { rows.push(`<h2 class="day">${esc(it.day)}</h2>`); lastDay = it.day; }
    const body = it.html != null ? it.html : esc(it.text).replace(/\n/g, "<br>");
    rows.push(`<div class="msg${it.thread ? " thread" : ""}" id="${esc(it.id)}"><div class="head"><b>${esc(it.senderName)}</b> <span class="uid">${esc(it.sender)}</span> `
      + `<time datetime="${Number.isFinite(it.ts) ? new Date(it.ts).toISOString() : ""}">${esc(it.time)}</time>${it.thread ? ` <span class="tag">${esc(L.inThread)}</span>` : ""}${it.edited ? ` <span class="tag">${esc(L.edited)}</span>` : ""}</div>`
      + `<div class="body">${body}</div>${it.attachment ? `<div class="att">📎 ${esc(it.attachment)}</div>` : ""}</div>`);
  }
  return `<!doctype html>
<html lang="${esc(meta.lang || "en")}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.room)}</title>
<style>
body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:860px;margin:0 auto;padding:24px;color:#222;background:#fff}
header{border-bottom:2px solid #f5b83d;margin-bottom:16px}h1{margin:0 0 4px}header p{margin:0 0 12px;color:#555}
.warn{background:#fff6e0;border-left:4px solid #f5b83d;padding:8px 12px;margin:0 0 12px}
h2.day{font-size:13px;color:#666;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #eee;margin:24px 0 8px}
.msg{padding:6px 0}.msg.thread{margin-left:24px;border-left:3px solid #e2dcea;padding-left:10px}
.head{font-size:14px}.uid,time{color:#777;font-size:12px}.tag{font-size:11px;background:#eee;border-radius:8px;padding:0 6px;color:#555}
.body{white-space:normal;word-wrap:break-word}.att{color:#555;font-size:14px}
pre{background:#f5f3f7;padding:8px;border-radius:6px;overflow-x:auto}code{background:#f5f3f7;border-radius:4px;padding:0 3px}
blockquote{border-left:3px solid #ccc;margin:4px 0;padding-left:10px;color:#555}a{color:#5b3d8c}
@media print{.msg{break-inside:avoid}}
</style>
</head>
<body>
<header><h1>${esc(meta.room)}</h1><p>${esc(L.summary)}</p>${meta.encrypted ? `<p class="warn">${esc(L.encrypted)}</p>` : ""}</header>
<main>
${rows.join("\n")}
</main>
</body>
</html>
`;
}

/** JSON export: room, date and the Matrix events (content as decrypted, edits applied). */
export function exportJson(meta, events) {
  return JSON.stringify({ format: "pticha-export", version: 1, room: { id: meta.roomId, name: meta.room, encrypted: !!meta.encrypted },
    exported_at: new Date(meta.exportedAtTs).toISOString(), exported_by: meta.exportedBy, events }, null, 2);
}
