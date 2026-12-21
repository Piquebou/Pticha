// Voice messages: recording with the microphone (fake device), sending (Matrix voice message format, as Element),
// player with waveform; the camera stays refused
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { launch, login, fx, roomItem, axeViolations } from "./helpers.js";

let s;
beforeAll(async () => {
  s = await launch({ args: ["--use-fake-device-for-media-stream"] });            // fake microphone, real permission checks
  await login(s.page, fx().users.carol);
  await roomItem(s.page, `club-${fx().run}`).click();
  await s.page.waitForSelector("#composer-area textarea");
});
afterAll(async () => { await s?.close(); s?.cleanup(); });

async function lastVoiceEvent() {
  const r = await fetch(`${fx().hs}/_matrix/client/v3/rooms/${encodeURIComponent(fx().rooms.club)}/messages?dir=b&limit=10`,
    { headers: { Authorization: "Bearer " + fx().users.bob.token } });
  return (await r.json()).chunk.find((e) => e.content?.["org.matrix.msc3245.voice"]);
}

describe("voice messages", () => {
  it("without a recording started by the user, the microphone is refused", async () => {
    const result = await s.page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "granted", (e) => e.name));
    expect(result).toBe("NotAllowedError");
  });
  it("record, listen, send: a Matrix voice message with duration and waveform", async () => {
    await s.page.click('#composer-area button[title="Record a voice message"]');
    await s.page.waitForSelector("#composer-area .voice-bar .vb-dot");
    await s.page.waitForTimeout(2500);
    await s.page.click("#composer-area .voice-bar >> text=Stop");
    await s.page.waitForSelector("#composer-area .voice-bar audio");
    expect(await axeViolations(s.page)).toEqual([]);                                             // recording bar (preview)
    await s.page.click("#composer-area .voice-bar >> text=Send");
    await s.page.waitForSelector("#composer-area .voice-bar", { state: "detached", timeout: 20000 });
    await expect.poll(lastVoiceEvent, { timeout: 20000 }).toBeTruthy();
    const c = (await lastVoiceEvent()).content;
    expect(c.msgtype).toBe("m.audio");
    expect(c.info.mimetype).toMatch(/^audio\/(ogg|webm)$/);
    expect(c["org.matrix.msc1767.audio"].duration).toBeGreaterThan(1500);
    expect(c["org.matrix.msc1767.audio"].waveform).toHaveLength(100);
    expect(c.url || c.file?.url).toMatch(/^mxc:\/\//);
  });
  it("the message shows the voice player, which plays the sound", async () => {
    const player = s.page.locator("#timeline .voice-player").last();
    await player.waitFor({ timeout: 20000 });
    expect(await player.locator(".vp-wave span").count()).toBe(60);
    expect(await axeViolations(s.page)).toEqual([]);                                             // player
    await player.locator(".vp-play").click();
    await expect.poll(() => player.locator(".vp-play").getAttribute("aria-label"), { timeout: 15000 }).toBe("Pause");
    await player.locator(".vp-speed").click();
    expect(await player.locator(".vp-speed").textContent()).toBe("1.5×");
  });
  it("after the recording, the microphone is refused again; the camera always is", async () => {
    const result = await s.page.evaluate(async () => [
      await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "granted", (e) => e.name),
      await navigator.mediaDevices.getUserMedia({ video: true }).then(() => "granted", (e) => e.name),
    ]);
    expect(result).toEqual(["NotAllowedError", "NotAllowedError"]);
  });
  it("no JavaScript error", () => { expect(s.errors).toEqual([]); });
});
