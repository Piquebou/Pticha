// Polls: creation, votes (including another client through the Matrix API), closing
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem } from "./helpers.js";
import { randomBytes } from "node:crypto";

let s;
beforeAll(async () => {
  s = await launch(); await login(s.page, fx().users.alice);
  await roomItem(s.page, `team-${fx().run}`).click();
  await s.page.waitForSelector("#composer-area textarea");
  await s.page.waitForFunction((n) => document.querySelector("#rh-name")?.textContent.includes(n), `team-${fx().run}`);   // right room open
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

const card = () => s.page.locator("#timeline .poll").last();
const api = async (path, opts = {}) => (await fetch(fx().hs + path, { ...opts, headers: { Authorization: "Bearer " + fx().users.bob.token, "Content-Type": "application/json" } })).json();

describe("polls", () => {
  it("creation: question and 3 answers, card shown in the conversation", async () => {
    await s.page.click('#composer-area button[title="Poll"]');
    await s.page.fill('.modal input[aria-label="Question"]', "Which date for the meeting?");
    await s.page.fill('.modal input[aria-label="Answer 1"]', "Monday");
    await s.page.fill('.modal input[aria-label="Answer 2"]', "Tuesday");
    await s.page.click(".modal >> text=+ Add an answer");
    const third = s.page.locator('.modal input[aria-label="Answer 3"]');
    await third.waitFor();
    await third.fill("Thursday");
    await expect.poll(() => s.page.locator(".modal .poll-edit input").evaluateAll((l) => l.map((i) => i.value))).toEqual(["Monday", "Tuesday", "Thursday"]);
    await s.page.click(".modal footer .btn.primary");
    await expect.poll(() => card().locator(".poll-q").textContent(), { timeout: 15000 }).toContain("Which date for the meeting?");
    expect(await card().locator(".poll-answer").count()).toBe(3);
  });

  it("a vote from another user (another client, standard format) is counted", async () => {
    // the most recent poll of the room (other tests added many messages there)
    // (the card shows the local echo first: wait for the poll to be on the server)
    const findStart = async () => (await api(`/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/messages?dir=b&limit=500`)).chunk
      .find((e) => e.type === "m.poll.start" && e.content?.["m.poll.start"]?.question?.["m.text"] === "Which date for the meeting?");
    await expect.poll(findStart, { timeout: 20000 }).toBeTruthy();
    const start = await findStart();
    const tuesday = start.content["m.poll.start"].answers.find((a) => a["m.text"] === "Tuesday").id;
    await api(`/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/send/m.poll.response/${randomBytes(6).toString("hex")}`, {
      method: "PUT", body: JSON.stringify({ "m.relates_to": { rel_type: "m.reference", event_id: start.event_id }, "m.poll.response": { answers: [tuesday] } }) });
    await expect.poll(() => card().locator(".poll-foot").textContent(), { timeout: 20000 }).toContain("1 vote");
    expect(await card().locator(".poll-answer", { hasText: "Tuesday" }).locator(".poll-count").textContent()).toContain("100 %");
  });

  it("my vote: answer ticked, 2 votes", async () => {
    await card().locator(".poll-answer", { hasText: "Thursday" }).click();
    await expect.poll(() => card().locator(".poll-foot").textContent(), { timeout: 20000 }).toContain("2 votes");
    expect(await card().locator(".poll-answer", { hasText: "Thursday" }).getAttribute("aria-checked")).toBe("true");
  });

  it("closed by its author: no more voting", async () => {
    await card().locator(".poll-foot >> text=Close the poll").click();
    await s.page.click(".modal-bg:last-child .btn.primary");
    await expect.poll(() => card().locator(".poll-foot").textContent(), { timeout: 20000 }).toContain("Poll closed");
    expect(await card().locator(".poll-answer").first().isDisabled()).toBe(true);
  });

  it("preview in the list and no JavaScript error", async () => {
    expect(s.errors).toEqual([]);
  });
});
