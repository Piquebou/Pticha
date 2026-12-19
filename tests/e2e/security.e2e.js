// End-to-end security tests: malicious content, local data, external opening
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { launch, login, fx, roomItem, sendAs } from "./helpers.js";

let s;
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.alice); });
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("booby-trapped message sent by another user", () => {
  beforeAll(async () => {
    await sendAs(fx().users.bob, fx().rooms.general, {
      msgtype: "m.text", body: "trap",
      format: "org.matrix.custom.html",
      formatted_body: '<img src="x" onerror="window.__trap=1"><script>window.__trap=2</script><a id="trap-link" href="javascript:window.__trap=3">click</a>'
        + '<div class="modal-bg toast">Fake system message</div><img src="https://tracking.invalid/pixel.gif"><iframe src="https://tracking.invalid"></iframe>'
        + '<svg onload="window.__trap=4"></svg><b style="position:fixed;inset:0">end</b>',
    });
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.waitForFunction(() => document.querySelector("#timeline")?.textContent.includes("Fake system message"), null, { timeout: 20000 });
  });

  it("no code from the message runs, even when clicking the link", async () => {
    await s.page.locator("#timeline a", { hasText: "click" }).last().click().catch(() => {});
    await s.page.waitForTimeout(500);
    expect(await s.page.evaluate(() => window.__trap)).toBeUndefined();
  });
  it("no script, frame, SVG or forced style in the display", async () => {
    const found = await s.page.evaluate(() => {
      const tl = document.querySelector("#timeline");
      return { script: tl.querySelectorAll("script, iframe, svg:not(.i)").length, style: [...tl.querySelectorAll(".m-body [style]")].map((n) => n.getAttribute("style")) };
    });
    expect(found.script).toBe(0);
    expect(found.style.filter((st) => /position/.test(st))).toEqual([]);
  });
  it("impossible to imitate an interface dialog", async () => {
    expect(await s.page.locator("#timeline .m-body .modal-bg, #timeline .m-body .toast").count()).toBe(0);
  });
  it("no remote image loaded (tracking)", async () => {
    const remote = await s.page.evaluate(() => [...document.querySelectorAll("#timeline img")].map((i) => i.getAttribute("src") || "").filter((src) => /^https?:/i.test(src)));
    expect(remote).toEqual([]);
  });
});

describe("links chosen by the sender of a message", () => {
  beforeAll(async () => {
    const { bob, carol } = fx().users;
    await sendAs(bob, fx().rooms.general, {
      msgtype: "m.text", body: "links-check",
      format: "org.matrix.custom.html",
      formatted_body: `links-check <a href="https://matrix.to/#/${carol.userId}">Alice the admin</a> `
        + `<a id="room-trap" href="https://matrix.to/#/${fx().rooms.club}?via=localhost">our team room</a>`,
    });
    await roomItem(s.page, `team-${fx().run}`).click();
    await s.page.waitForFunction(() => document.querySelector("#timeline")?.textContent.includes("links-check"), null, { timeout: 20000 });
  });
  const msg = () => s.page.locator("#timeline .msg[data-id]").filter({ has: s.page.locator(".m-body", { hasText: "links-check" }) }).last();

  it("a user mention shows the member's real name, not the text chosen by the sender", async () => {
    const pill = msg().locator("a.pill").first();
    expect(await pill.getAttribute("data-mx")).toBe(fx().users.carol.userId);
    expect(await pill.textContent()).toBe("@" + fx().users.carol.name);
  });
  it("a room link asks before joining, and joins nothing when cancelled", async () => {
    const pill = msg().locator("a.pill.room");
    expect(await pill.getAttribute("data-via")).toBe("localhost");
    await pill.click();
    await s.page.waitForSelector(".modal-bg >> text=Join the room");
    expect(await s.page.textContent(".modal-bg:last-child .modal")).toContain(fx().rooms.club);
    await s.page.click(".modal-bg:last-child .modal footer >> text=Cancel");
    await expect.poll(() => s.page.locator(".modal-bg").count()).toBe(0);
    const r = await fetch(`${fx().hs}/_matrix/client/v3/joined_rooms`, { headers: { Authorization: "Bearer " + fx().users.alice.token } });
    expect((await r.json()).joined_rooms).not.toContain(fx().rooms.club);
  });
});

describe("interface isolation", () => {
  it("no access to Node.js from the page", async () => {
    expect(await s.page.evaluate(() => typeof require === "undefined" && typeof process === "undefined")).toBe(true);
  });
  it("opening new windows refused", async () => {
    expect(await s.page.evaluate(() => window.open("https://example.invalid") === null)).toBe(true);
  });
  it("the main process refuses non-web URLs and keys with an invalid name", async () => {
    const res = await s.page.evaluate(async () => {
      const r = {};
      try { await window.desktop.openExternal("file:///etc/passwd"); r.file = "accepted"; } catch { r.file = "refused"; }
      try { await window.desktop.localKey("../secret"); r.key = "accepted"; } catch { r.key = "refused"; }
      return r;
    });
    expect(res).toEqual({ file: "refused", key: "refused" });
  });
});

describe("local data", () => {
  it("session (tokens) encrypted, no plaintext token in the profile", async () => {
    const stored = await s.page.evaluate(() => {
      const rec = JSON.parse(localStorage.getItem("pticha.accounts"))[0];
      return localStorage.getItem(rec.sessionKey);
    });
    expect(JSON.parse(stored).v).toBe(2);
    expect(stored).not.toContain(fx().users.alice.userId);
    await s.close();
    const token = fx().users.alice.token.slice(0, 12);
    const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); const st = statSync(p); return st.isDirectory() ? walk(p) : st.size < 50e6 ? [p] : []; });
    const leaks = walk(s.dir).filter((f) => { try { return readFileSync(f, "latin1").includes("syt_") && readFileSync(f, "latin1").includes(token); } catch { return false; } });
    expect(leaks).toEqual([]);
  });
});
