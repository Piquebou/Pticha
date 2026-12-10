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

  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
