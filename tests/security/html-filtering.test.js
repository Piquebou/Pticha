// @vitest-environment jsdom
// Received messages: HTML provided by other users, so potentially malicious.
// jsdom environment (standards-compliant DOM): happy-dom does not let DOMPurify filter correctly.
import { describe, it, expect } from "vitest";
import { sanitizeMessageHtml, stripReplyFallback } from "../../src/sanitize.js";

const dom = (html) => { const d = document.createElement("div"); d.innerHTML = sanitizeMessageHtml(html); return d; };

describe("message HTML filtering", () => {
  it("removes scripts and event handlers", () => {
    const d = dom('<b onclick="alert(1)">bold</b><script>alert(1)</script><img src="mxc://a/b" onerror="alert(1)"><svg onload="alert(1)"><circle/></svg>');
    expect(d.querySelector("script, svg")).toBeNull();
    for (const n of d.querySelectorAll("*")) for (const a of n.attributes) expect(a.name.startsWith("on"), a.name).toBe(false);
    expect(d.querySelector("b").textContent).toBe("bold");
  });
  it("neutralises dangerous links", () => {
    for (const href of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "vbscript:x", "data:text/html,<script>alert(1)</script>"]) {
      const a = dom(`<a href="${href}">link</a>`).querySelector("a");
      expect(a.getAttribute("href"), href).toBeNull();
    }
    expect(dom('<a href="https://example.com">ok</a>').querySelector("a").getAttribute("href")).toBe("https://example.com");
  });
  it("removes embedding, form and style elements", () => {
    const d = dom('<iframe src="https://x"></iframe><object data="x"></object><embed src="x"><form action="https://x"><input name="p"><button>ok</button></form><style>*{display:none}</style><link rel="stylesheet" href="https://x"><meta http-equiv="refresh" content="0;url=https://x"><base href="https://x">');
    expect(d.querySelector("iframe, object, embed, form, input, button, style, link, meta, base")).toBeNull();
  });
  it("forbids inline styles and ids", () => {
    const d = dom('<span style="position:fixed;inset:0" id="login">x</span>');
    expect(d.querySelector("span").hasAttribute("style")).toBe(false);
    expect(d.querySelector("span").hasAttribute("id")).toBe(false);
  });
  it("prevents imitating the interface with its CSS classes (dialog, alert…)", () => {
    const d = dom('<div class="modal-bg toast err">Fake system message</div><code class="language-js hidden">x</code>');
    expect(d.querySelector("div").hasAttribute("class")).toBe(false);
    expect(d.querySelector("code").getAttribute("class")).toBe("language-js");
  });
  it("no remote image: only Matrix images (mxc://) are kept", () => {
    expect(dom('<img src="https://tracking.example/pixel.gif">').querySelector("img").hasAttribute("src")).toBe(false);
    expect(dom('<img src="http://192.168.1.1/x.png">').querySelector("img").hasAttribute("src")).toBe(false);
    expect(dom('<img src="data:image/png;base64,AAAA">').querySelector("img").hasAttribute("src")).toBe(false);
    expect(dom('<img src="mxc://server/abc" alt=":ok:">').querySelector("img").getAttribute("src")).toBe("mxc://server/abc");
  });
  it("keeps legitimate formatting", () => {
    const d = dom('<p><strong>a</strong> <em>b</em> <del>c</del></p><ul><li>x</li></ul><ol start="3"><li>y</li></ol><blockquote>q</blockquote><pre><code class="language-py">print()</code></pre><table><tr><td>1</td></tr></table><font data-mx-color="#ff0000">red</font>');
    expect(d.querySelectorAll("strong, em, del, ul, ol, blockquote, pre, code, table, font")).toHaveLength(10);
    expect(d.querySelector("ol").getAttribute("start")).toBe("3");
    expect(d.querySelector("font").getAttribute("data-mx-color")).toBe("#ff0000");
  });
  it("unexpected data-* attributes removed", () => {
    expect(dom('<span data-action="logout">x</span>').querySelector("span").hasAttribute("data-action")).toBe(false);
  });
  it("removes the reply fallback quote", () => {
    expect(stripReplyFallback("<mx-reply><blockquote>old</blockquote></mx-reply>reply")).toBe("reply");
    expect(stripReplyFallback(null)).toBe("");
    expect(sanitizeMessageHtml("<mx-reply><a href='javascript:x'>a</a></mx-reply><b>ok</b>")).toBe("<b>ok</b>");
  });
});
