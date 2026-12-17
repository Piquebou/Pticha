// Administration panel (server administrators) and debug mode
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, login, fx, sendAs } from "./helpers.js";

const adminApi = async (method, path, body) => {
  const r = await fetch(fx().hs + path, { method, headers: { Authorization: "Bearer " + fx().users.root.token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
const menuLabels = (page) => page.locator("#ctxmenu button").allTextContents();

describe("non-administrator", () => {
  it("no \"Administration\" in the account menu", async () => {
    const s = await launch();
    try {
      await login(s.page, fx().users.alice);
      await expect.poll(() => s.page.evaluate(() => true)).toBe(true);
      await s.page.waitForTimeout(1500);                                         // admin check done at start-up
      await s.page.click("#nb-me");
      expect(await menuLabels(s.page)).not.toContain("Administration");
    } finally { await s.close(); s.cleanup(); }
  });
});

describe("administration panel (server administrator)", () => {
  let s;
  const temp = () => `@${fx().run}_temp:${fx().users.root.userId.split(":")[1]}`;
  beforeAll(async () => { s = await launch(); await login(s.page, fx().users.root); });
  afterAll(async () => { await s?.close(); s?.cleanup(); });
  const panel = () => s.page.locator(".modal .adm");
  const open = async () => {
    await expect.poll(async () => { await s.page.click("#nb-me"); const l = await menuLabels(s.page); if (!l.includes("Administration")) await s.page.keyboard.press("Escape"); return l; }, { timeout: 15000 }).toContain("Administration");
    await s.page.click("#ctxmenu >> text=Administration");
    await panel().waitFor();
  };
  const tab = (name) => s.page.click(`.adm-tab[data-tab="${name}"]`);

  it("server tab: Synapse version, number of accounts and rooms", async () => {
    await open();
    await expect.poll(() => panel().textContent(), { timeout: 15000 }).toMatch(/Synapse version\s*\d/);
    expect(await panel().textContent()).toMatch(/Accounts\s*\d+/);
  });

  it("switching tabs before one has loaded: the chosen tab stays shown (the server tab used to overwrite it)", async () => {
    await tab("server");
    await tab("users");
    await s.page.waitForTimeout(2000);
    expect(await panel().locator('input[type="search"]').isVisible()).toBe(true);
    expect(await panel().textContent()).not.toContain("Synapse version");
  });

  it("users: search, details (devices, rooms)", async () => {
    await tab("users");
    await s.page.fill('.adm input[type="search"]', fx().users.alice.name);
    const row = panel().locator(".adm-row", { hasText: fx().users.alice.userId });
    await row.waitFor({ timeout: 15000 });
    await row.click();
    await expect.poll(() => panel().locator(".adm-head").textContent(), { timeout: 15000 }).toContain(fx().users.alice.userId);
    expect(await panel().textContent()).toContain("Devices");
    await expect.poll(() => panel().locator(".adm-list").nth(1).textContent(), { timeout: 15000 }).toContain(`team-${fx().run}`);   // room names load one by one
  });

  it("create a user, reset their password (they can sign in with it), suspend, then deactivate", async () => {
    await s.page.click(".adm-back");
    await s.page.click(".adm-bar >> text=Create a user");
    await s.page.fill('.modal input[aria-label="User ID"]', temp());
    await s.page.fill('.modal input[aria-label="Display name"]', "Temporary account");
    await s.page.click(".modal-bg:last-child .modal footer .btn.primary");
    await expect.poll(async () => (await adminApi("GET", `/_synapse/admin/v2/users/${encodeURIComponent(temp())}`)).name, { timeout: 15000 }).toBe(temp());

    await s.page.fill('.adm input[type="search"]', `${fx().run}_temp`);
    await panel().locator(".adm-row", { hasText: temp() }).click();
    await panel().locator(".adm-head", { hasText: temp() }).waitFor();
    // reset password: the generated one works
    await panel().locator("button", { hasText: "Reset the password" }).click();
    const pw = await s.page.locator('.modal-bg:last-child input[aria-label="New password"]').inputValue();
    expect(pw).toHaveLength(20);
    await s.page.click(".modal-bg:last-child .modal footer .btn.primary");
    await expect.poll(async () => (await fetch(fx().hs + "/_matrix/client/v3/login", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "m.login.password", identifier: { type: "m.id.user", user: temp() }, password: pw }) })).status, { timeout: 15000 }).toBe(200);
    // suspend
    await panel().locator(".cb-actions button", { hasText: /^Suspend$/ }).click();
    await s.page.click(".modal-bg:last-child .btn.danger");
    await expect.poll(async () => (await adminApi("GET", `/_synapse/admin/v2/users/${encodeURIComponent(temp())}`)).suspended, { timeout: 15000 }).toBe(true);
    await expect.poll(() => panel().locator(".adm-head .adm-badge").allTextContents()).toContain("suspended");
    // deactivate
    await panel().locator(".cb-actions button", { hasText: /^Deactivate$/ }).click();
    await s.page.click(".modal-bg:last-child .modal footer .btn.danger");
    await expect.poll(async () => (await adminApi("GET", `/_synapse/admin/v2/users/${encodeURIComponent(temp())}`)).deactivated, { timeout: 15000 }).toBe(true);
  });

  it("an administrator cannot deactivate or suspend their own account from the panel", async () => {
    await s.page.click(".adm-back");
    await s.page.fill('.adm input[type="search"]', fx().users.root.name);
    await panel().locator(".adm-row", { hasText: fx().users.root.userId }).click();
    await panel().locator(".adm-head", { hasText: fx().users.root.userId }).waitFor();
    expect(await panel().locator(".cb-actions button", { hasText: /^Deactivate$/ }).isDisabled()).toBe(true);
    expect(await panel().locator(".cb-actions button", { hasText: /^Suspend$/ }).isDisabled()).toBe(true);
  });

  it("rooms: block / unblock, then delete a room (members removed, room blocked)", async () => {
    const name = `doomed-${fx().run}`;
    const { room_id } = await (await fetch(fx().hs + "/_matrix/client/v3/createRoom", { method: "POST",
      headers: { Authorization: "Bearer " + fx().users.bob.token, "Content-Type": "application/json" }, body: JSON.stringify({ name, preset: "public_chat" }) })).json();
    await tab("rooms");
    await s.page.fill('.adm input[type="search"]', name);
    await panel().locator(".adm-row", { hasText: name }).click({ timeout: 15000 });
    await panel().locator(".adm-head", { hasText: name }).waitFor();
    await panel().locator(".cb-actions button", { hasText: /^Block$/ }).click();
    await s.page.click(".modal-bg:last-child .btn.danger");
    await expect.poll(async () => (await adminApi("GET", `/_synapse/admin/v1/rooms/${encodeURIComponent(room_id)}/block`)).block, { timeout: 15000 }).toBe(true);
    await panel().locator(".cb-actions button", { hasText: /^Unblock$/ }).click();
    await expect.poll(async () => (await adminApi("GET", `/_synapse/admin/v1/rooms/${encodeURIComponent(room_id)}/block`)).block, { timeout: 15000 }).toBe(false);
    await panel().locator(".cb-actions button", { hasText: "Delete the room" }).click();
    await s.page.click(".modal-bg:last-child .modal footer .btn.danger");
    await expect.poll(async () => (await adminApi("GET", `/_synapse/admin/v1/rooms/${encodeURIComponent(room_id)}`)).errcode || "exists", { timeout: 30000, interval: 1000 }).toBe("M_NOT_FOUND");
    expect((await adminApi("GET", `/_synapse/admin/v1/rooms/${encodeURIComponent(room_id)}/block`)).block).toBe(true);
  });

  it("reports: a reported message is listed with its content; closing it removes it", async () => {
    const { bob, alice } = fx().users;
    const eventId = await sendAs(bob, fx().rooms.general, { msgtype: "m.text", body: `report me ${fx().run}` });
    const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.general)}/report/${encodeURIComponent(eventId)}`, { method: "POST",
      headers: { Authorization: "Bearer " + alice.token, "Content-Type": "application/json" }, body: JSON.stringify({ reason: `spam ${fx().run}`, score: -100 }) });
    expect(r.ok).toBe(true);
    await tab("reports");
    const row = panel().locator(".adm-row", { hasText: `spam ${fx().run}` });
    await row.click({ timeout: 15000 });
    await expect.poll(() => panel().locator(".adm-quote").textContent(), { timeout: 15000 }).toContain(`report me ${fx().run}`);
    expect(await panel().textContent()).toContain(bob.userId);
    await panel().locator("button", { hasText: "Close the report" }).click();
    await expect.poll(async () => (await adminApi("GET", "/_synapse/admin/v1/event_reports?limit=100")).event_reports.some((x) => x.event_id === eventId), { timeout: 15000 }).toBe(false);
  });

  it("media: a user's upload can be quarantined then deleted", async () => {
    const { bob } = fx().users;
    // unique bytes: Synapse quarantines on upload a file identical to one already quarantined (previous runs)
    const gif = Buffer.concat([Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64"), Buffer.from(fx().run + Math.random())]);
    const up = await (await fetch(`${fx().hs}/_matrix/media/v3/upload?filename=admin-${fx().run}.gif`, { method: "POST", body: gif,
      headers: { Authorization: "Bearer " + bob.token, "Content-Type": "image/gif" } })).json();
    const mediaId = up.content_uri.split("/").pop();
    const media = async () => (await adminApi("GET", `/_synapse/admin/v1/users/${encodeURIComponent(bob.userId)}/media?limit=100`)).media.find((m) => m.media_id === mediaId);
    await tab("users");
    await s.page.fill('.adm input[type="search"]', bob.name);
    await panel().locator(".adm-row", { hasText: bob.userId }).click({ timeout: 15000 });
    const row = panel().locator(".adm-row", { hasText: `admin-${fx().run}.gif` });
    await row.waitFor({ timeout: 15000 });
    await row.locator("button", { hasText: /^Quarantine$/ }).click();
    await expect.poll(async () => !!(await media())?.quarantined_by, { timeout: 15000 }).toBe(true);
    await panel().locator(".adm-row", { hasText: `admin-${fx().run}.gif` }).locator("button", { hasText: /^Delete$/ }).click();
    await s.page.click(".modal-bg:last-child .btn.danger");
    await expect.poll(async () => !!(await media()), { timeout: 15000 }).toBe(false);
  });

  it("statistics and federation tabs load (media space per user listed)", async () => {
    const { carol } = fx().users;                                              // (bob's only file was deleted above)
    await fetch(`${fx().hs}/_matrix/media/v3/upload?filename=stats.txt`, { method: "POST", body: "stats", headers: { Authorization: "Bearer " + carol.token, "Content-Type": "text/plain" } });
    await tab("stats");
    await s.page.locator('.adm input[type="search"]').first().fill(carol.name);
    await panel().locator(".adm-row", { hasText: carol.userId }).first().waitFor({ timeout: 15000 });
    await tab("federation");
    await expect.poll(() => panel().locator(".adm-list").textContent(), { timeout: 15000 }).toBeTruthy();
    expect(await panel().locator(".error").count()).toBe(0);
  });

  it("registration tokens: create, then delete", async () => {
    const token = `tok-${fx().run}`;
    const listed = async () => (await adminApi("GET", "/_synapse/admin/v1/registration_tokens")).registration_tokens.find((t) => t.token === token);
    await tab("tokens");
    await panel().locator("button", { hasText: "Create a token" }).click();
    await s.page.fill('.modal-bg:last-child input[aria-label="Token"]', token);
    await s.page.fill('.modal-bg:last-child input[aria-label="Number of uses"]', "2");
    await s.page.click(".modal-bg:last-child .modal footer .btn.primary");
    await expect.poll(async () => (await listed())?.uses_allowed, { timeout: 15000 }).toBe(2);
    await panel().locator(".adm-row", { hasText: token }).locator("button", { hasText: "Delete" }).click({ timeout: 15000 });
    await s.page.click(".modal-bg:last-child .btn.danger");
    await expect.poll(async () => !!(await listed()), { timeout: 15000 }).toBe(false);
  });

  it("advanced settings: rate limit override (then server default), account data shown read-only", async () => {
    const { bob } = fx().users;
    const rl = async () => adminApi("GET", `/_synapse/admin/v1/users/${encodeURIComponent(bob.userId)}/override_ratelimit`);
    await tab("users");
    await s.page.fill('.adm input[type="search"]', bob.name);
    await panel().locator(".adm-row", { hasText: bob.userId }).click({ timeout: 15000 });
    await panel().locator("button", { hasText: /^Change$/ }).click({ timeout: 15000 });
    await s.page.fill('.modal-bg:last-child input[aria-label="Messages per second"]', "0");
    await s.page.fill('.modal-bg:last-child input[aria-label="Burst"]', "0");
    await s.page.click(".modal-bg:last-child .modal footer .btn.primary");
    await expect.poll(async () => (await rl()).messages_per_second, { timeout: 15000 }).toBe(0);
    await expect.poll(() => panel().textContent()).toContain("No limit");
    await panel().locator(".adm-bar button", { hasText: "Server default" }).click();
    await expect.poll(async () => (await rl()).messages_per_second, { timeout: 15000 }).toBeUndefined();
    await panel().locator("button", { hasText: "Account data (read only)" }).click();
    await expect.poll(() => s.page.locator(".modal-bg:last-child .adm-json").textContent(), { timeout: 15000 }).toContain("m.direct");
    await s.page.click(".modal-bg:last-child .modal footer .btn.secondary");
  });

  it("CSV import: valid lines created (password given or generated), invalid line ignored, results shown", async () => {
    const domain = fx().users.root.userId.split(":")[1];
    const csv = join(s.dir, "accounts.csv");
    writeFileSync(csv, `username;displayname;password;admin\n${fx().run}_csv1;"Csv One";Csv-pass-12345;no\n@${fx().run}_csv2:${domain};Csv Two;;\n;no id;;\n`);
    await tab("users");
    await panel().locator("button", { hasText: "Import (CSV)" }).click();
    await s.page.setInputFiles('.modal-bg:last-child input[type="file"]', csv);
    await expect.poll(() => s.page.locator(".modal-bg:last-child .adm-csv").textContent()).toContain("2 accounts to create");
    expect(await s.page.locator(".modal-bg:last-child .adm-csv").textContent()).toContain("1 line without a valid user ID");
    await s.page.click(".modal-bg:last-child .modal footer .btn.primary");
    await expect.poll(() => s.page.locator(".modal-bg:last-child .modal").textContent(), { timeout: 20000 }).toContain("2 created, 0 failed.");
    const generated = await s.page.locator(".modal-bg:last-child .adm-passwords").textContent();
    expect(generated).toContain(`@${fx().run}_csv2:${domain};`);
    await s.page.click(".modal-bg:last-child .modal footer .btn.primary");
    const login = async (user, password) => (await fetch(fx().hs + "/_matrix/client/v3/login", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "m.login.password", identifier: { type: "m.id.user", user }, password }) })).status;
    expect(await login(`${fx().run}_csv1`, "Csv-pass-12345")).toBe(200);
    expect(await login(`${fx().run}_csv2`, generated.trim().split("\n").pop().split(";")[1])).toBe(200);
    expect((await adminApi("GET", `/_synapse/admin/v2/users/${encodeURIComponent(`@${fx().run}_csv1:${domain}`)}`)).displayname).toBe("Csv One");
  });

  it("room history viewer: latest messages, older ones, jump to a date", async () => {
    await tab("rooms");
    await s.page.fill('.adm input[type="search"]', `team-${fx().run}`);
    await panel().locator(".adm-row", { hasText: `team-${fx().run}` }).click({ timeout: 15000 });
    await panel().locator(".cb-actions button", { hasText: /^History$/ }).click();
    const hist = s.page.locator(".modal-bg:last-child .adm-history");
    await expect.poll(() => hist.locator(".adm-row").count(), { timeout: 15000 }).toBeGreaterThan(10);
    await s.page.fill('.modal-bg:last-child input[aria-label="Go to a date"]', "2000-01-01T00:00");
    await expect.poll(() => hist.textContent(), { timeout: 15000 }).toContain("m.room.create");
    await s.page.click(".modal-bg:last-child .modal footer .btn.secondary >> text=Close");
  });

  it("space: its rooms are listed in the room details", async () => {
    const { bob } = fx().users;
    const post = async (path, body, method = "POST") => (await fetch(fx().hs + path, { method, headers: { Authorization: "Bearer " + bob.token, "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    const name = `space-${fx().run}`;
    const { room_id } = await post("/_matrix/client/v3/createRoom", { name, preset: "public_chat", creation_content: { type: "m.space" } });
    await post(`/_matrix/client/v3/rooms/${encodeURIComponent(room_id)}/state/m.space.child/${encodeURIComponent(fx().rooms.general)}`, { via: [bob.userId.split(":")[1]] }, "PUT");
    await panel().locator(".adm-back").click();
    await s.page.fill('.adm input[type="search"]', name);
    await panel().locator(".adm-row", { hasText: name }).click({ timeout: 15000 });
    await expect.poll(() => panel().locator(".adm-tree").textContent(), { timeout: 15000 }).toContain(`team-${fx().run}`);
  });

  it("no \"null\" text shown for absent sections (server, user and room details)", async () => {
    await tab("server");
    await expect.poll(() => panel().textContent(), { timeout: 15000 }).toContain("Synapse version");
    expect(await panel().textContent()).not.toMatch(/null|undefined/);
    await tab("rooms");
    await s.page.fill('.adm input[type="search"]', `team-${fx().run}`);
    await panel().locator(".adm-row", { hasText: `team-${fx().run}` }).click({ timeout: 15000 });
    await panel().locator(".adm-head").waitFor();
    await s.page.waitForTimeout(1000);
    expect(await panel().textContent()).not.toMatch(/null|undefined/);
    await tab("users");
    await s.page.fill('.adm input[type="search"]', fx().users.alice.name);
    await panel().locator(".adm-row", { hasText: fx().users.alice.userId }).click({ timeout: 15000 });
    await panel().locator(".adm-head").waitFor();
    await s.page.waitForTimeout(1500);
    expect(await panel().textContent()).not.toMatch(/null|undefined/);
  });

  it("no JavaScript error", async () => {
    await s.page.keyboard.press("Escape");
    expect(s.errors).toEqual([]);
  });
});

describe("debug mode: live log", () => {
  it("off by default; on: \"Debug log\" in the menu, sync events shown, no token", async () => {
    const s = await launch();
    try {
      await login(s.page, fx().users.carol);
      await s.page.click("#nb-me");
      expect(await menuLabels(s.page)).not.toContain("Debug log");
      await s.page.click("#ctxmenu >> text=Preferences");
      await s.page.locator("label.toggle-row", { hasText: "Debug mode" }).locator("input").check();
      await s.page.click(".modal .btn.primary");
      await s.page.click("#nb-me");
      await s.page.click("#ctxmenu >> text=Debug log");
      const log = s.page.locator(".modal .debug-log");
      await expect.poll(() => log.textContent(), { timeout: 10000 }).toMatch(/\[sync\] .*→ (PREPARED|SYNCING)/);
      console.warn("test entry with token", fx().users.carol.token);              // from the test process: not in the page
      await s.page.evaluate((t) => console.warn("leak test", t), fx().users.carol.token);
      await expect.poll(() => log.textContent()).toContain("leak test");
      expect(await log.textContent()).not.toContain(fx().users.carol.token.slice(4));
      expect(s.errors).toEqual([]);
    } finally { await s.close(); s.cleanup(); }
  });
});
