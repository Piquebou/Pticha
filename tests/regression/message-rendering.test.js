// @vitest-environment jsdom
// Regression tests for the rendering of received messages (standards-compliant DOM, as in the application)
import { describe, it, expect } from "vitest";
import { sanitizeMessageHtml } from "../../src/sanitize.js";

describe("received messages", () => {
  it("custom emojis (mxc:// images) were removed by the filtering", () => {
    expect(sanitizeMessageHtml('<img src="mxc://server/abc" alt=":party:" data-mx-emoticon>')).toContain('src="mxc://server/abc"');
  });
  it("a message could imitate an interface dialog through its CSS classes", () => {
    expect(sanitizeMessageHtml('<div class="modal-bg">x</div>')).toBe("<div>x</div>");
  });
  it("syntax highlighting keeps its language class", () => {
    expect(sanitizeMessageHtml('<pre><code class="language-python">x</code></pre>')).toContain('class="language-python"');
  });
});

describe("dialogs", () => {
  it("the initial focus does not steal typing already started in the dialog (slow machine)", async () => {
    const { modal } = await import("../../src/util.js");
    document.body.innerHTML = '<div id="modal-root"></div>';
    const a = document.createElement("input"), b = document.createElement("input");
    modal("Test", [a, b], []);
    b.focus();                                   // the user is already in the second field
    await new Promise((r) => setTimeout(r, 60));
    expect(document.activeElement).toBe(b);
  });
});
