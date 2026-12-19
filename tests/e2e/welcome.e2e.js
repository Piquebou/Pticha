// Welcome guide: first sign-in of a new account
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, accountData } from "./helpers.js";

let s;
beforeAll(async () => { s = await launch(); await login(s.page, fx().users.erin); });
afterAll(async () => { await s?.close(); s?.cleanup(); });

describe("welcome guide", () => {
  it("opens on first sign-in, in 4 steps", async () => {
    await s.page.waitForSelector(".modal .welcome", { timeout: 30000 });
    expect(await s.page.textContent(".modal .welcome h3")).toBe("Welcome to pticha");
    expect(await s.page.locator(".welcome-steps .dot").count()).toBe(4);
    expect(await s.page.textContent(".welcome-map")).toContain("Direct messages");
  });

  it("steps: essentials, security (recovery key state), notifications", async () => {
    const next = s.page.locator(".welcome-nav .btn.primary");
    await next.click();
    expect(await s.page.textContent(".welcome h3")).toBe("The essentials");
    expect(await s.page.locator(".welcome kbd").count()).toBeGreaterThan(3);
    await next.click();
    expect(await s.page.textContent(".welcome h3")).toBe("Your messages are protected");
    expect(await s.page.locator(".welcome-status").count()).toBe(1);
    await next.click();
    expect(await s.page.textContent(".welcome h3")).toBe("Notifications and availability");
    expect(await next.textContent()).toBe("Get started");
    await next.click();
    await expect.poll(() => s.page.locator(".modal .welcome").count()).toBe(0);
  });

  it("remembered in the Matrix profile: does not reopen by itself, but stays available from the menu", async () => {
    await expect.poll(async () => (await accountData(fx().users.erin, "io.github.piquebou.pticha.welcome"))?.done, { timeout: 15000 }).toBe(true);
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Welcome guide");
    await s.page.waitForSelector(".modal .welcome");
    await s.page.click(".welcome-nav >> text=Skip");
    await expect.poll(() => s.page.locator(".modal .welcome").count()).toBe(0);
  });

  it("security step: once the recovery key is set up, the security dialog closes and the step shows it is done", async () => {
    await s.page.click("#nb-me");
    await s.page.click("#ctxmenu >> text=Welcome guide");
    await s.page.waitForSelector(".modal .welcome");
    const next = s.page.locator(".welcome-nav .btn.primary");
    await next.click(); await next.click();                                  // step 3: security
    expect(await s.page.textContent(".welcome h3")).toBe("Your messages are protected");
    expect(await s.page.textContent(".welcome-status")).toContain("not set up yet");
    await s.page.click(".welcome >> text=Set up now");
    await s.page.click(".modal-bg:last-child .modal footer >> text=Set up encryption");
    // the server may ask for the password before the keys are uploaded
    const pw = s.page.locator('.modal-bg:last-child input[type="password"]');
    const key = s.page.locator(".modal-bg:last-child .recovery-key");
    await expect.poll(async () => (await key.count()) || (await pw.count() && (await s.page.textContent(".modal-bg:last-child .modal-title")).includes("password") ? "pw" : 0), { timeout: 30000 }).toBeTruthy();
    if (!(await key.count())) { await pw.fill(fx().password); await s.page.click(".modal-bg:last-child .modal footer .btn.primary"); }
    await key.waitFor({ timeout: 30000 });
    await s.page.click(".modal-bg:last-child >> text=I have saved my key");
    // the security dialog is gone, the guide shows the key is set up and no longer offers to set it up
    await expect.poll(() => s.page.locator(".modal").count(), { timeout: 30000 }).toBe(1);
    await expect.poll(() => s.page.textContent(".welcome-status")).toContain("✓ Recovery key set up for this account.");
    expect(await s.page.locator(".welcome >> text=Set up now").count()).toBe(0);
    await s.page.click(".welcome-nav >> text=Skip");
  });

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
