// Custom sections of the conversation list
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, accountData } from "./helpers.js";

let s;
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.dave); });
afterAll(async () => { await s?.close(); s?.cleanup(); });

const names = (sel) => s.page.locator(sel).allTextContents();
const sectionRooms = async (title) => s.page.evaluate((t) => {
  const out = []; let inSec = false;
  for (const n of document.querySelectorAll("#room-list > *")) {
    if (n.classList.contains("sb-section")) { inSec = n.textContent.trim() === t; continue; }
    if (inSec) out.push(n.querySelector(".sb-name")?.textContent);
  }
  return out;
}, title);
const moveTo = async (room, value) => {
  await roomItem(s.page, room).click({ button: "right" });
  await s.page.click("#ctxmenu >> text=Move to a section…");
  await s.page.selectOption('.modal select[aria-label="Section"]', value);
  await s.page.click(".modal .btn.primary");
};

describe("custom sections", () => {
  it("new \"Projects\" section from a room menu", async () => {
    await moveTo("room-003", "__new");
    await s.page.fill('.modal input[aria-label="Section name"]', "Projects");
    await s.page.click(".modal .btn.primary");
    await expect.poll(() => sectionRooms("Projects"), { timeout: 15000 }).toEqual(["room-003"]);
  });

  it("file other rooms, order chosen by hand (up / down)", async () => {
    const id = await s.page.evaluate(() => [...document.querySelectorAll(".sb-section.custom")].length);
    expect(id).toBe(1);
    for (const r of ["room-007", "room-001"]) {
      await roomItem(s.page, r).click({ button: "right" });
      await s.page.click("#ctxmenu >> text=Move to a section…");
      const opt = await s.page.locator('.modal select[aria-label="Section"] option', { hasText: "Projects" }).getAttribute("value");
      await s.page.selectOption('.modal select[aria-label="Section"]', opt);
      await s.page.click(".modal .btn.primary");
    }
    await expect.poll(() => sectionRooms("Projects"), { timeout: 15000 }).toEqual(["room-003", "room-007", "room-001"]);
    await roomItem(s.page, "room-001").click({ button: "right" });
    await s.page.click("#ctxmenu >> text=Move up in the section");
    await expect.poll(() => sectionRooms("Projects"), { timeout: 15000 }).toEqual(["room-003", "room-001", "room-007"]);
  });

  it("drag and drop: change the order in the section", async () => {
    await roomItem(s.page, "room-007").dragTo(roomItem(s.page, "room-003"));
    await expect.poll(() => sectionRooms("Projects"), { timeout: 15000 }).toEqual(["room-007", "room-003", "room-001"]);
  });

  it("room in a section: \"Notifications…\" of the room menu still shows the notification choices", async () => {
    await roomItem(s.page, "room-003").click();
    await s.page.click("#tb-more");
    await s.page.click("#ctxmenu >> text=Notifications…");
    const menu = await s.page.textContent("#ctxmenu");
    expect(menu).toContain("All messages");
    expect(menu).toContain("Mentions only");
    expect(menu).not.toContain("Move up in the section");
    await s.page.keyboard.press("Escape");
  });

  it("saved in the Matrix profile (follows the user across devices)", async () => {
    const data = await accountData(fx().users.dave, "io.github.piquebou.pticha.sections");
    expect(data.sections).toHaveLength(1);
    expect(data.sections[0].name).toBe("Projects");
    expect(data.sections[0].rooms).toHaveLength(3);
  });

  it("rename then delete the section: rooms go back to \"Rooms\"", async () => {
    const head = s.page.locator(".sb-section.custom");
    await head.click({ button: "right" });
    await s.page.click("#ctxmenu >> text=Rename");
    await s.page.fill('.modal input[aria-label="Section name"]', "Projects 2027");
    await s.page.click(".modal .btn.primary");
    await expect.poll(() => names(".sb-section.custom"), { timeout: 15000 }).toEqual([expect.stringContaining("Projects 2027")]);
    await s.page.locator(".sb-section.custom").click({ button: "right" });
    await s.page.click("#ctxmenu >> text=Delete the section");
    await s.page.click(".modal-bg:last-child .btn.danger");
    await expect.poll(() => s.page.locator(".sb-section.custom").count(), { timeout: 15000 }).toBe(0);
    expect(await roomItem(s.page, "room-003").count()).toBe(1);
  });

  it("padlock in the list = end-to-end encrypted room (not public / private), same as the room info", async () => {
    const icon = (r) => roomItem(s.page, r).locator(".sb-icon").getAttribute("title");
    expect(await icon("room-009")).toBe("End-to-end encrypted");
    expect(await icon("room-008")).toBe("Not encrypted");
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
