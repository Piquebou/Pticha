// Filtering of received message HTML (untrusted content, provided by other users)
import DOMPurify from "dompurify";

const ALLOWED_TAGS = ["font", "del", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "p", "a", "ul", "ol", "sup", "sub", "li", "b", "i", "u", "strong", "em",
  "strike", "s", "code", "hr", "br", "div", "table", "thead", "tbody", "tr", "th", "td", "caption", "pre", "span", "details", "summary", "img"];
const ALLOWED_ATTR = ["href", "data-mx-color", "data-mx-bg-color", "color", "class", "start", "src", "alt", "title", "height", "width", "data-mx-emoticon"];

/** Removes the fallback quote (<mx-reply>) some clients add to replies. */
export const stripReplyFallback = (html) => String(html || "").replace(/<mx-reply>[\s\S]*?<\/mx-reply>/g, "");

// Protocols allowed in links and images: web, mail, and Matrix media (mxc:) — without which
// custom emojis inserted in messages were removed. javascript:, data:, vbscript:… remain refused.
const ALLOWED_URI = /^(?:(?:https?|mailto|tel|matrix|mxc):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

let hooked = false;
function installHooks() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
    // A message cannot borrow the interface's CSS classes (imitation of windows, alerts…):
    // only the language classes of code blocks are kept
    if (data.attrName === "class") {
      data.attrValue = data.attrValue.split(/\s+/).filter((c) => /^language-[\w+#-]+$/.test(c)).join(" ");
      if (!data.attrValue) data.keepAttr = false;
    }
    // Images: Matrix media only (mxc://) — no remote image (tracking, IP address leak)
    if (data.attrName === "src" && !/^mxc:\/\//i.test(data.attrValue)) data.keepAttr = false;
  });
}

/** Cleaned message HTML: tags and attributes of the Matrix subset, safe links, no script. */
export function sanitizeMessageHtml(html) {
  installHooks();
  return DOMPurify.sanitize(stripReplyFallback(html), { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOWED_URI_REGEXP: ALLOWED_URI });
}
