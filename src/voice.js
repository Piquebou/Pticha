// Voice messages: recording format, waveform, Matrix content (MSC3245 voice message + MSC1767 audio,
// as sent and read by Element). Pure functions; the recording itself is done by the application.

export const MAX_VOICE_MS = 15 * 60e3;
export const WAVEFORM_POINTS = 100;

/** Recording format: Ogg Opus when available (read everywhere), otherwise WebM Opus. */
export function pickRecorderMime(isSupported) {
  for (const m of ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm"]) if (isSupported(m)) return m;
  return "";
}

/** File name of a recording from its format ("Voice message.ogg"). */
export const voiceFileName = (mime, label = "Voice message") => `${label}.${/ogg/.test(mime) ? "ogg" : /webm/.test(mime) ? "webm" : "audio"}`;

/** Waveform: loudness of `points` equal parts of the sound (samples between -1 and 1), from 0 to 1024. */
export function waveform(samples, points = WAVEFORM_POINTS) {
  const n = samples?.length || 0;
  if (!n) return new Array(points).fill(0);
  const out = [];
  for (let i = 0; i < points; i++) {
    const from = Math.floor((i * n) / points), to = Math.max(from + 1, Math.floor(((i + 1) * n) / points));
    let sum = 0;
    for (let j = from; j < to && j < n; j++) sum += samples[j] * samples[j];
    out.push(Math.sqrt(sum / (to - from)));
  }
  const max = Math.max(...out) || 1;
  return out.map((v) => Math.round((v / max) * 1024));
}

/** Waveform read from a received message: up to 100 numbers from 0 to 1024, otherwise a flat line. */
export function readWaveform(content, points = WAVEFORM_POINTS) {
  const w = content?.["org.matrix.msc1767.audio"]?.waveform;
  if (!Array.isArray(w) || !w.length) return new Array(points).fill(256);
  const clean = w.slice(0, 1000).map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(1024, v)) : 0));
  // resampled to the number of bars shown
  return Array.from({ length: points }, (_, i) => clean[Math.min(clean.length - 1, Math.floor((i * clean.length) / points))]);
}

/** Is it a voice message (and not an audio file)? */
export const isVoiceMessage = (content) => content?.msgtype === "m.audio" && !!content["org.matrix.msc3245.voice"];

/** Duration of an audio message in milliseconds (0 when unknown). */
export function audioDuration(content) {
  const d = content?.["org.matrix.msc1767.audio"]?.duration ?? content?.info?.duration;
  return Number.isFinite(d) && d > 0 ? Math.round(d) : 0;
}

/** "1:05" from milliseconds. */
export function formatDuration(ms) {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Content of a voice message: { url } or { file } from the upload, format, size, duration (ms), waveform. */
export function voiceContent({ upload, mime, size, duration, wave, body }) {
  return {
    msgtype: "m.audio", body, ...upload,
    info: { mimetype: mime, size, duration },
    "org.matrix.msc1767.audio": { duration, waveform: wave },
    "org.matrix.msc3245.voice": {},
    "org.matrix.msc1767.text": body,
  };
}
