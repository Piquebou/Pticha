import { describe, it, expect } from "vitest";
import { toHtml, isFormatted, insideOpenFence } from "../../src/markdown.js";

describe("toHtml — message formatting", () => {
  it("bold with one or two asterisks", () => {
    expect(toHtml("a *word* here")).toBe("a <strong>word</strong> here");
    expect(toHtml("a **word** here")).toBe("a <strong>word</strong> here");
  });
  it("italic, strikethrough", () => {
    expect(toHtml("_italic_")).toBe("<em>italic</em>");
    expect(toHtml("__italic__")).toBe("<em>italic</em>");
    expect(toHtml("~struck~ and ~~also~~")).toBe("<del>struck</del> and <del>also</del>");
  });
  it("leaves compound words and arithmetic alone", () => {
    expect(toHtml("snake_case_var")).toBe("snake_case_var");
    expect(toHtml("2*3*4")).toBe("2*3*4");
  });
  it("inline code: content protected from formatting", () => {
    expect(toHtml("`*not bold*`")).toBe("<code>*not bold*</code>");
    expect(toHtml("`<b>`")).toBe("<code>&lt;b&gt;</code>");
  });
  it("code block with a language, content escaped", () => {
    expect(toHtml("```js\nif (a < b) {}\n```")).toBe('<pre><code class="language-js">if (a &lt; b) {}</code></pre>');
  });
  it("code block without a language and surrounding text", () => {
    expect(toHtml("before\n```\nx\n```\nafter")).toBe("before<pre><code>x</code></pre>after");
  });
  it("quotes, bulleted and numbered lists", () => {
    expect(toHtml("> one\n> two")).toBe("<blockquote>one<br>two</blockquote>");
    expect(toHtml("- a\n- b")).toBe("<ul><li>a</li><li>b</li></ul>");
    expect(toHtml("1. x\n2. y")).toBe("<ol><li>x</li><li>y</li></ol>");
    expect(toHtml("3. x\n4. y")).toBe('<ol start="3"><li>x</li><li>y</li></ol>');
  });
  it("headings", () => {
    expect(toHtml("# Title")).toBe("<h1>Title</h1>");
    expect(toHtml("### Subtitle")).toBe("<h3>Subtitle</h3>");
  });
  it("markdown links and bare addresses (http/https only)", () => {
    expect(toHtml("[site](https://example.com)")).toBe('<a href="https://example.com">site</a>');
    expect(toHtml("see https://example.com/a_b_c, ok")).toBe('see <a href="https://example.com/a_b_c">https://example.com/a_b_c</a>, ok');
    expect(toHtml("[x](javascript:alert(1))")).not.toContain("href=\"javascript");
  });
  it("mentions turned into matrix.to links", () => {
    const html = toHtml("Hi @Bob !", new Map([["@Bob", "@bob:example.com"]]));
    expect(html).toBe('Hi <a href="https://matrix.to/#/@bob:example.com">@Bob</a> !');
  });
  it("escapes typed HTML (no injection)", () => {
    const html = toHtml('<img src=x onerror="alert(1)"> & "quotes"');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&amp;");
    expect(html).toContain("&quot;");
  });
  it("line breaks", () => {
    expect(toHtml("line1\nline2")).toBe("line1<br>line2");
  });
});

describe("isFormatted", () => {
  it("false for plain text, true as soon as there is formatting", () => {
    expect(isFormatted("hello", toHtml("hello"))).toBe(false);
    expect(isFormatted("a\nb", toHtml("a\nb"))).toBe(false);
    expect(isFormatted("*a*", toHtml("*a*"))).toBe(true);
  });
});

describe("insideOpenFence", () => {
  it("detects a code block opened before the cursor", () => {
    expect(insideOpenFence("```js\nfoo")).toBe(true);
    expect(insideOpenFence("```js\nfoo\n```")).toBe(false);
    expect(insideOpenFence("nothing")).toBe(false);
  });
});

describe("closeOpenFence", () => {
  it("closes an open code block, leaving the rest alone", async () => {
    const { closeOpenFence } = await import("../../src/markdown.js");
    expect(closeOpenFence("```js\nfoo")).toBe("```js\nfoo\n```");
    expect(closeOpenFence("```\nfoo\n\n")).toBe("```\nfoo\n```");
    expect(closeOpenFence("```js\nfoo\n```")).toBe("```js\nfoo\n```");
    expect(closeOpenFence("text `code`")).toBe("text `code`");
  });
});
