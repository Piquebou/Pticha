// Emojis: the whole Unicode set (flags, keycaps…) by category, search, ":" autocompletion;
// GIF pack: a whole folder of images imported at once
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, login, fx, roomItem, accountData, axeViolations } from "./helpers.js";

const composer = "#composer-area textarea";
let s;
beforeAll(async () => {
  s = await launch();
  await login(s.page, fx().users.carol);
  await roomItem(s.page, `club-${fx().run}`).click();
  await s.page.waitForSelector(composer);
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("emoji picker", () => {
  const open = async () => { await s.page.click('#composer-area button[title="Emoji"]'); await s.page.waitForSelector("#emoji-picker:not(.hidden) .emoji-grid button"); };
  it("categories: the Flags tab goes to the flags (France, rainbow flag…)", async () => {
    await open();
    expect(await s.page.locator("#emoji-picker .emoji-tabs button").count()).toBe(9);
    await s.page.click('#emoji-picker .emoji-tabs button[title="Flags"]');
    const fr = s.page.locator('#emoji-picker .emoji-grid button[title=":france:"]');
    await expect.poll(() => fr.isVisible()).toBe(true);
    expect(await s.page.locator("#emoji-picker .emoji-grid button").count()).toBeGreaterThan(1800);
    expect(await axeViolations(s.page)).toEqual([]);
  });
  it("search with several words and numbers: \"flag fr\", \"one\"", async () => {
    await s.page.fill("#emoji-picker input", "flag fr");
    expect(await s.page.locator("#emoji-picker .emoji-grid button").first().textContent()).toBe("\u{1F1EB}\u{1F1F7}");
    await s.page.fill("#emoji-picker input", "one");
    expect(await s.page.locator('#emoji-picker .emoji-grid button[title=":one:"]').count()).toBe(1);
    await s.page.click('#emoji-picker .emoji-grid button[title=":one:"]');
    expect(await s.page.inputValue(composer)).toContain("1️⃣");
    await s.page.fill(composer, "");
  });
  it("\":\" autocompletion knows the new emojis", async () => {
    await s.page.type(composer, "go :keycap_te");
    await expect.poll(() => s.page.textContent("#popover").catch(() => ""), { timeout: 10000 }).toContain("\u{1F51F}");
    await s.page.keyboard.press("Escape");
    await s.page.fill(composer, "");
  });
});

describe("emoticons", () => {
  it("\":)\", \";)\" and \":D\" are sent as emojis; a time is left alone", async () => {
    const tag = "emo" + fx().run.slice(-5);
    await s.page.fill(composer, `${tag} thanks :) see you at 12:30 ;) :D`);
    await s.page.keyboard.press("Enter");
    const body = s.page.locator("#timeline .m-body", { hasText: tag }).last();
    await expect.poll(() => body.textContent(), { timeout: 15000 }).toBe(`${tag} thanks \u{1F642} see you at 12:30 \u{1F609} \u{1F600}`);
  });
});

describe("GIF pack: import a folder", () => {
  it("every image of the folder is uploaded, named after its file; the pack is saved in the profile", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pticha-gifs-"));
    // 1x1 GIF, made unique (the test server quarantines identical files)
    const gif = (tag) => Buffer.concat([Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64"), Buffer.from(tag + Math.random())]);
    for (const n of ["dancing_parrot", "party_parrot", "fast_parrot"]) writeFileSync(join(dir, n + ".gif"), gif(n));
    writeFileSync(join(dir, "readme.txt"), "not an image");
    await s.page.click('#composer-area button[title="GIF"]');
    await s.page.click("button:has-text(\"My GIFs\")");
    await s.page.setInputFiles('.modal input[aria-label="Import a folder"]', dir);
    await expect.poll(() => s.page.locator(".modal .pack-item").count(), { timeout: 30000 }).toBe(3);
    expect(await s.page.textContent(".modal")).toContain("3 images");
    await s.page.click(".modal footer >> text=Save");
    await expect.poll(async () => Object.keys((await accountData(fx().users.carol, "im.ponies.user_emotes"))?.images || {}).sort(), { timeout: 15000 })
      .toEqual(["dancing_parrot", "fast_parrot", "party_parrot"]);
    rmSync(dir, { recursive: true, force: true });
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
