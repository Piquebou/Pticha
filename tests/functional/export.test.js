// Export of a conversation: file name, readable page (escaped, no script, nothing from outside), JSON
import { describe, it, expect } from "vitest";
import { exportFileName, exportHtml, exportJson } from "../../src/export.js";

const labels = { inThread: "in a thread", edited: "edited", summary: "Exported on 1/2/2026 by alice", encrypted: "Contains decrypted messages." };
const item = (extra) => ({ id: "$1", sender: "@a:x", senderName: "Alice", ts: Date.UTC(2026, 0, 2, 9), time: "09:00", day: "2 January 2026", text: "hi", ...extra });

describe("export", () => {
  it("file name made of letters, digits and dashes", () => {
    const d = new Date(Date.UTC(2026, 11, 21));
    expect(exportFileName("\u00c9quipe / Projet #1", d, "html")).toBe("pticha-equipe-projet-1-2026-12-21.html");
    expect(exportFileName("", d, "json")).toBe("pticha-conversation-2026-12-21.json");
    expect(exportFileName("../../etc", d, "html")).toBe("pticha-etc-2026-12-21.html");
  });
  it("readable page: day headings, names, thread and edit marks, text escaped", () => {
    const html = exportHtml({ room: "Team <b>", labels, lang: "en" }, [
      item({ text: "<script>alert(1)</script>\nline 2" }),
      item({ id: "$2", day: "3 January 2026", thread: true, edited: true, attachment: "plan.pdf", text: "ok" }),
    ]);
    expect(html).toContain("<title>Team &lt;b&gt;</title>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;<br>line 2");
    expect(html).not.toContain("<script>");
    expect(html.match(/<h2 class="day">/g)).toHaveLength(2);
    expect(html).toContain('class="msg thread"');
    expect(html).toContain("in a thread");
    expect(html).toContain("📎 plan.pdf");
    expect(html).toContain("default-src 'none'");                                  // nothing from outside, no script
    expect(html).not.toContain(labels.encrypted);
  });
  it("an encrypted room is said so; filtered HTML is kept as is", () => {
    const html = exportHtml({ room: "Secret", labels, encrypted: true }, [item({ html: "<b>bold</b>" })]);
    expect(html).toContain('<p class="warn">Contains decrypted messages.</p>');
    expect(html).toContain("<b>bold</b>");
  });
  it("JSON: room, date and events", () => {
    const j = JSON.parse(exportJson({ roomId: "!r", room: "Team", encrypted: true, exportedAtTs: Date.UTC(2026, 0, 1), exportedBy: "@a:x" }, [{ event_id: "$1" }]));
    expect(j).toEqual({ format: "pticha-export", version: 1, room: { id: "!r", name: "Team", encrypted: true }, exported_at: "2026-01-01T00:00:00.000Z", exported_by: "@a:x", events: [{ event_id: "$1" }] });
  });
});
