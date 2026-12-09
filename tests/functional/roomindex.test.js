// Room list index: copy of the last rendering, restored at start-up
import { describe, it, expect, beforeEach } from "vitest";
import { snapshotIndex, restoreIndex, cleanIndexFragment, inlineAvatars, INDEX_VERSION } from "../../src/roomindex.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
let list, filter;
beforeEach(() => {
  document.body.innerHTML = '<div id="acc-filter" class="hidden"></div><div id="room-list"></div>';
  list = document.querySelector("#room-list");
  filter = document.querySelector("#acc-filter");
});
const item = (id, name, avatarStyle = "") =>
  `<div class="sb-item extended active" data-room="${id}" data-acc="a1"><span class="sb-av"><span class="avatar x36 has-img" data-ini="${name[0]}" data-bg="rgb(1, 2, 3)" style="${avatarStyle.replace(/"/g, "&quot;")}"></span></span><span class="sb-name">${name}</span><span class="badge primary">3</span></div>`;

describe("room list index", () => {
  it("round trip: rooms, badges and IDs restored, without an \"active\" room", async () => {
    list.innerHTML = item("!a:x", "Team", `background-image: url("${PNG}")`) + item("!b:x", "Project");
    const snap = await snapshotIndex(list, filter, async () => null);
    expect(snap.v).toBe(INDEX_VERSION);
    expect(snap.filter).toBe("");                                   // filters hidden (single account)
    list.innerHTML = "";
    expect(restoreIndex(list, filter, snap)).toBe(true);
    expect([...list.querySelectorAll(".sb-item")].map((n) => n.dataset.room)).toEqual(["!a:x", "!b:x"]);
    expect(list.querySelectorAll(".badge").length).toBe(2);
    expect(list.querySelector(".active")).toBeNull();
    expect(list.classList.contains("from-index")).toBe(true);
  });

  it("avatars: (short-lived) blob: address replaced by a thumbnail, or by the initials", async () => {
    list.innerHTML = item("!a:x", "Alpha", 'background-image: url("blob:app://local/1")') + item("!b:x", "Beta", 'background-image: url("blob:app://local/2")');
    await inlineAvatars(list, async (u) => (u.endsWith("/1") ? PNG : null));
    const [a, b] = list.querySelectorAll(".avatar");
    expect(a.style.backgroundImage).toContain("data:image/png");
    expect(b.style.backgroundImage).toBe("");
    expect(b.textContent).toBe("B");
    expect(b.classList.contains("has-img")).toBe(false);
  });

  it("account filters kept when they are shown", async () => {
    list.innerHTML = item("!a:x", "A");
    filter.innerHTML = '<button class="acc-chip on">All</button>';
    filter.classList.remove("hidden");
    const snap = await snapshotIndex(list, filter, async () => null);
    filter.innerHTML = ""; filter.classList.add("hidden");
    restoreIndex(list, filter, snap);
    expect(filter.textContent).toBe("All");
    expect(filter.classList.contains("hidden")).toBe(false);
  });

  it("index missing, empty or from another version: ignored", () => {
    expect(restoreIndex(list, filter, null)).toBe(false);
    expect(restoreIndex(list, filter, { v: INDEX_VERSION + 1, list: "<div></div>" })).toBe(false);
    expect(restoreIndex(list, filter, { v: INDEX_VERSION, list: "" })).toBe(false);
  });

  it("too large: no index", async () => {
    list.innerHTML = item("!a:x", "x".repeat(3.2 * 1024 * 1024));
    expect(await snapshotIndex(list, filter, async () => null)).toBeNull();
  });
});

describe("index: no active content restored (security)", () => {
  it("scripts, event handlers, links and external resources removed", () => {
    const tpl = document.createElement("template");
    tpl.innerHTML = `<div class="sb-item" onclick="alert(1)"><script>alert(2)</script><img src="https://tracking.example/p.gif">
      <a href="javascript:alert(3)">x</a><iframe src="https://example.org"></iframe>
      <span class="avatar" style="background-image: url(&quot;https://tracking.example/a.png&quot;)"></span>
      <span class="avatar ok" style="background-image: url(&quot;${PNG}&quot;)"></span>
      <svg><use href="https://example.org/s.svg#i"></use></svg></div>`;
    const root = cleanIndexFragment(tpl.content);
    const html = root.firstElementChild.outerHTML;
    expect(html).not.toMatch(/onclick|<script|<img|<a |<iframe|tracking|javascript:|example\.org/);
    expect(root.querySelector(".avatar.ok").style.backgroundImage).toContain("data:image/png");
  });
});
