// Voice messages: format, waveform, Matrix content compatible with Element
import { describe, it, expect } from "vitest";
import { pickRecorderMime, voiceFileName, waveform, readWaveform, isVoiceMessage, audioDuration, formatDuration, voiceContent } from "../../src/voice.js";

describe("voice messages", () => {
  it("records in Ogg Opus when possible, otherwise WebM", () => {
    expect(pickRecorderMime(() => true)).toBe("audio/ogg;codecs=opus");
    expect(pickRecorderMime((m) => m.startsWith("audio/webm"))).toBe("audio/webm;codecs=opus");
    expect(pickRecorderMime(() => false)).toBe("");
    expect(voiceFileName("audio/ogg;codecs=opus")).toBe("Voice message.ogg");
    expect(voiceFileName("audio/webm")).toBe("Voice message.webm");
  });
  it("waveform: 100 values from 0 to 1024, the loudest part at 1024", () => {
    const samples = new Float32Array(10000);
    for (let i = 5000; i < 6000; i++) samples[i] = i % 2 ? 0.8 : -0.8;
    const w = waveform(samples);
    expect(w).toHaveLength(100);
    expect(Math.max(...w)).toBe(1024);
    expect(w[0]).toBe(0);
    expect(w.every((v) => Number.isInteger(v) && v >= 0 && v <= 1024)).toBe(true);
    expect(waveform(new Float32Array(0))).toEqual(new Array(100).fill(0));
    expect(waveform(new Float32Array(30).fill(0.5))).toHaveLength(100);          // fewer samples than bars
  });
  it("received waveform: cleaned and resampled; missing → flat line", () => {
    expect(readWaveform({ "org.matrix.msc1767.audio": { waveform: [0, 2048, -5, "x"] } }, 4)).toEqual([0, 1024, 0, 0]);
    expect(readWaveform({}, 3)).toEqual([256, 256, 256]);
    expect(readWaveform({ "org.matrix.msc1767.audio": { waveform: [10, 20] } }, 4)).toEqual([10, 10, 20, 20]);
  });
  it("recognises a voice message and its duration", () => {
    expect(isVoiceMessage({ msgtype: "m.audio", "org.matrix.msc3245.voice": {} })).toBe(true);
    expect(isVoiceMessage({ msgtype: "m.audio" })).toBe(false);
    expect(audioDuration({ "org.matrix.msc1767.audio": { duration: 4200.4 } })).toBe(4200);
    expect(audioDuration({ info: { duration: 3000 } })).toBe(3000);
    expect(audioDuration({ info: { duration: -1 } })).toBe(0);
    expect(formatDuration(65000)).toBe("1:05");
    expect(formatDuration(0)).toBe("0:00");
  });
  it("content of a voice message as Element sends it", () => {
    const c = voiceContent({ upload: { url: "mxc://x/y" }, mime: "audio/ogg", size: 10, duration: 1500, wave: [1, 2], body: "Voice message.ogg" });
    expect(c).toEqual({ msgtype: "m.audio", body: "Voice message.ogg", url: "mxc://x/y", info: { mimetype: "audio/ogg", size: 10, duration: 1500 },
      "org.matrix.msc1767.audio": { duration: 1500, waveform: [1, 2] }, "org.matrix.msc3245.voice": {}, "org.matrix.msc1767.text": "Voice message.ogg" });
  });
});
