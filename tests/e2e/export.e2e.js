// Export of a conversation: readable page and JSON, saved where the user chooses (here, a test folder)
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, login, fx, roomItem } from "./helpers.js";

let s, dir;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "pticha-export-"));
  s = await launch();
  // the save dialog is replaced: downloads go to the test folder
  await s.app.evaluate(({ session }, d) => { session.defaultSession.on("will-download", (_e, item) => item.setSavePath(d + "/" + item.getFilename())); }, dir);
  await login(s.page, fx().users.carol);
  await roomItem(s.page, `club-${fx().run}`).click();
  await s.page.locator("#timeline .m-body", { hasText: "Outing on Sunday" }).waitFor({ timeout: 20000 });
});
afterAll(async () => { await s?.close(); s?.cleanup(); rmSync(dir, { recursive: true, force: true }); });

async function exportAs(format, range = "all") {
  await s.page.click("#tb-more");
  await s.page.click("#ctxmenu >> text=Export the conversation…");
  await s.page.selectOption('.modal select[aria-label="Format"]', format);
  await s.page.selectOption('.modal select[aria-label="Messages"]', range);
  await s.page.click(".modal footer >> text=Export");
  const ext = format === "html" ? ".html" : ".json";
  await expect.poll(() => readdirSync(dir).filter((f) => f.endsWith(ext)).length, { timeout: 30000 }).toBe(1);
  const file = readdirSync(dir).find((f) => f.endsWith(ext));
  await expect.poll(() => readFileSync(join(dir, file), "utf8").length).toBeGreaterThan(100);
  return { file, text: readFileSync(join(dir, file), "utf8") };
}

describe("conversation export", () => {
  it("readable page: messages, names, no script, nothing loaded from outside", async () => {
    const { file, text } = await exportAs("html");
    expect(file).toBe(`pticha-club-${fx().run}-${new Date().toISOString().slice(0, 10)}.html`);
    expect(text).toContain("Outing on Sunday");
    expect(text).toContain(fx().users.bob.userId);
    expect(text).toContain(`<title>club-${fx().run}</title>`);
    expect(text).not.toMatch(/<script|<img|<iframe/i);
    expect(text).toContain("default-src 'none'");
  });
  it("JSON: the Matrix events of the room", async () => {
    const { text } = await exportAs("json", "loaded");
    const j = JSON.parse(text);
    expect(j.format).toBe("pticha-export");
    expect(j.room.name).toBe(`club-${fx().run}`);
    expect(j.events.some((e) => e.content.body === "Outing on Sunday" && e.sender === fx().users.bob.userId)).toBe(true);
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
