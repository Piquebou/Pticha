// pticha — Matrix messaging client
import { t as T, tp, tOr, locale, getLanguage, LANGUAGES, setLanguagePref } from "./i18n.js";
import * as sdk from "matrix-js-sdk";
import { CryptoEvent, VerificationPhase, VerificationRequestEvent, VerifierEvent, decodeRecoveryKey, deriveRecoveryKeyFromPassphrase } from "matrix-js-sdk/lib/crypto-api/index.js";
import { sanitizeMessageHtml } from "./sanitize.js";
import hljs from "highlight.js/lib/common";
import { toHtml, isFormatted, insideOpenFence, closeOpenFence } from "./markdown.js";
import { EMOJIS, EMOJI_GROUPS } from "./emojis.js";
import EMOJI_FR from "../locales/emoji/fr.json";
import EMOJI_ES from "../locales/emoji/es.json";
import EMOJI_DE from "../locales/emoji/de.json";
import EMOJI_IT from "../locales/emoji/it.json";
import EMOJI_PT from "../locales/emoji/pt.json";
import { icon, hydrateIcons } from "./icons.js";
import { $, $$, el, esc, reconcile, toast, fmtTime, fmtDay, fmtShort, fmtAgo, fmtSize, colorFor, initials, showMenu, hideMenu, menuAt, modal, KEEP, confirmModal, closeTopModal, placeFloating, chime } from "./util.js";
import { CONFIG } from "./config.js";
import { INDEX_KEY, snapshotIndex, restoreIndex } from "./roomindex.js";
import { matches, highlight, snippet, terms, normalize as normalizeSearch } from "./search.js";
import { STATUS_DURATIONS, statusExpiry, presenceMessage, quietHoursActive } from "./status.js";
import { messagePresets, reminderPresets, parseLocalDateTime, dueItems, whenLabel } from "./scheduler.js";
import { POLL_START, POLL_RESPONSE, POLL_END, isPollStart, parsePoll, buildPoll, buildResponse, buildEnd, tally, responseAnswers, MAX_ANSWERS } from "./polls.js";
import { SAVED_EVENT, normalizeSaved, isSaved, toggleSaved, removeSaved } from "./saved.js";
import { SPACE_ORDER_EVENT, spaceChildren, roomsInSpace, topLevelSpaces, orderSpaces, moveSpace, normalizeSpaceOrder } from "./spaces.js";
import { SECTIONS_EVENT, normalizeSections, sectionOf, addSection, renameSection, removeSection, moveSection, placeRoom, stepRoomInSection, orderedRooms } from "./sections.js";
import { ACCOUNT_COLORS, loadRecords as loadRecordsFrom, newRecord as newRecordFor, sealJson, openJson, importAesKey } from "./accounts.js";
import { isInsecureServer, prepareOutgoing, MAX_EVENT_BYTES, estimatedEventBytes, isTextTooLarge, longMessageFileName, matrixToTarget, matrixToVia, roomNotifyRights, EMOTICONS, aggregateUnread, badgeLabel, chooseOwner, stripeGradient, normalizeUserId, normalizeRoomAddress, notificationsMuted, isDirectMention } from "./logic.js";
import { THEME_EVENT, ZONES, DEFAULT_THEME, applyTheme, getTheme, onThemeChange, normalize, sameTheme, cssColor } from "./theme.js";
import { cacheClear } from "./diskcache.js";
import { MAX_VOICE_MS, pickRecorderMime, voiceFileName, waveform, readWaveform, isVoiceMessage, audioDuration, formatDuration, voiceContent } from "./voice.js";
import { exportFileName, exportHtml, exportJson } from "./export.js";
import { notesSince, startupNotes } from "./changelog.js";
import { setMediaClients, mediaUrl, cachedMediaUrl, encryptAttachment, imageSize, makeThumbnail } from "./media.js";
import { AdminApi } from "./admin.js";
import { MasAdminApi } from "./masadmin.js";
import { openAdminPanel } from "./adminpanel.js";
import * as dbg from "./debuglog.js";

dbg.captureConsole(window);

// ======================================================================
//  Constants, preferences
// ======================================================================
// ======================================================================
//  Accounts: several Matrix servers connected in parallel
// ======================================================================
// Account record: { id, label, color, sessionKey, cryptoPrefix, syncDb, cryptoKeyed, nagKey }
// Each account's tokens are encrypted on disk (AES-256-GCM, key protected by the operating system);
// without system protection (Linux without a secret service), they stay in clear, for lack of anything better.
let records = [];               // saved records
const accounts = [];            // started accounts: { rec, session, client, me, saveChain, librariesJoined, syncState }
let activeAcc = null;           // account of the displayed room (or chosen for the last action)
let sessionKeyP = null;
function sessionKey() {
  sessionKeyP ||= (async () => {
    const k = await window.desktop?.localKey?.("session").catch(() => null);
    return k ? importAesKey(k) : null;
  })();
  return sessionKeyP;
}
const loadRecords = () => loadRecordsFrom(localStorage);
const saveRecords = () => localStorage.setItem("pticha.accounts", JSON.stringify(records));
const newRecord = () => newRecordFor(records);
const makeAcc = (rec) => ({ rec, session: null, client: null, me: null, saveChain: Promise.resolve(), librariesJoined: false, syncState: null });
function saveSession(acc, s) {
  acc.session = s;
  // Serialised writes: two close token refreshes cannot be swapped
  acc.saveChain = acc.saveChain.then(async () => {
    localStorage.setItem(acc.rec.sessionKey, JSON.stringify(await sealJson(await sessionKey(), s)));
  }).catch((e) => console.error("session", e));
  return acc.saveChain;
}
async function loadSession(acc) {
  const raw = localStorage.getItem(acc.rec.sessionKey);
  if (!raw) return null;
  const o = JSON.parse(raw);
  if (o.v !== 2) { await saveSession(acc, o); return o; }   // former plaintext session: encrypted on the fly
  return (acc.session = await openJson(await sessionKey(), o));
}
const sessionInfo = () => activeAcc?.session || {};
const accOf = (room) => accounts.find((a) => a.client === room?.client) || null;
const accLabel = (acc) => acc?.rec.label || acc?.client?.getDomain() || acc?.me?.split(":").slice(1).join(":") || T("Account");
const multi = () => accounts.length > 1;
/** Makes an account "active": the screens and actions of the displayed room apply to this account. */
function useAccount(acc) {
  if (!acc || activeAcc === acc) return;
  activeAcc = acc;
  client = acc.client;
  me = acc.me;
  renderMe();
}
const PLATFORM = window.desktop?.platform || "web";
const DEVICE_NAME = T("pticha (") + ({ win32: T("Windows"), darwin: "macOS", linux: T("Linux") }[PLATFORM] || PLATFORM) + ")";
const MOD = PLATFORM === "darwin" ? "⌘" : T("Ctrl");
const isMod = (e) => (PLATFORM === "darwin" ? e.metaKey : e.ctrlKey);

const DEFAULT_PREFS = {
  viewMode: "extended", showAvatars: true, sort: "activity", groupUnread: false, groupFav: true, groupType: true,
  sendOnEnter: true, closeToTray: true, notifications: true, sound: true, urlPreviews: true, showJoinLeave: true, updateCheck: true, spacesBar: true, emoticons: true,
  quietHours: { enabled: false, days: [1, 2, 3, 4, 5], start: "18:30", end: "08:30", weekend: true },
  uiScale: 100, density: "comfortable", highContrast: false, reduceMotion: false,
};
const prefs = { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem("pticha.prefs") || "{}") };
const savePrefs = () => localStorage.setItem("pticha.prefs", JSON.stringify(prefs));
let collapsed = JSON.parse(localStorage.getItem("pticha.collapsed") || "{}");

let client = null;
let me = null;
let currentRoomId = null;
let mainComposer = null;
let threadComposer = null;
let pendingRecoveryKey = null;
const navHistory = { stack: [], pos: -1 };
const nodeCache = new Map();
const profileCache = new Map();
const previewCache = new Map();

// Lightweight render timing (available through window.ptichaPerf, useful for diagnostics)
const perfStats = (window.ptichaPerf = {});
function timed(name, fn) {
  const t0 = performance.now();
  try { return fn(); }
  finally {
    const d = performance.now() - t0, s = (perfStats[name] ||= { n: 0, total: 0, max: 0 });
    s.n++; s.total += d; s.max = Math.max(s.max, d); s.last = d;
  }
}

hydrateIcons();
$("#nb-kbd").textContent = MOD + "+K";

// Emojis : index par code court
const SHORTCODES = new Map();
for (const [em, kw] of EMOJIS) { const k = kw.split(" ")[0]; if (!SHORTCODES.has(k)) SHORTCODES.set(k, em); }
// Emoji search: English short names and keywords, plus the keywords of the interface language; accents ignored;
// several words: each one must start a keyword ("drapeau fr", "red heart")
const EMOJI_LOCAL = { fr: EMOJI_FR, es: EMOJI_ES, de: EMOJI_DE, it: EMOJI_IT, pt: EMOJI_PT }[getLanguage()] || {};
const emojiWords = new Map(EMOJIS.map(([em, kw]) => [em, (kw + " " + (EMOJI_LOCAL[em] || "")).trim().split(" ")]));
/** Emojis matching a search, best first: short name starting with the search, then other keywords (Unicode order). */
function searchEmojis(query) {
  const q = normalizeSearch(query).replace(/\u00df/g, "ss").trim();
  const hits = EMOJIS.filter(([em]) => emojiMatches(em, query));
  const byName = hits.filter(([, kw]) => kw.split(" ")[0].startsWith(q.replace(/\s+/g, "_")));
  return [...byName, ...hits.filter((h) => !byName.includes(h))];
}
function emojiMatches(em, query) {
  // same folding as the message search (accents, ligatures), plus German "\u00df"
  const terms = normalizeSearch(query).replace(/\u00df/g, "ss").split(/\s+/).filter(Boolean);
  const w = emojiWords.get(em) || [];
  return terms.every((t) => w.some((k) => k.startsWith(t)));
}

// ======================================================================
//  Avatars
// ======================================================================
function avatarEl(id, name, mxc, size = 36) {
  const a = el("span", { class: "avatar x" + size });
  a.style.backgroundColor = colorFor(id);
  a.textContent = initials(name);
  a.dataset.ini = a.textContent; a.dataset.bg = a.style.backgroundColor;   // fallback for the room index
  if (mxc) {
    const sz = size > 40 ? 240 : 96;
    // Whole image (no cropping); transparent background for PNGs instead of the initial's colour
    const show = (u) => { a.style.backgroundImage = `url("${u}")`; a.style.backgroundColor = "transparent"; a.classList.add("has-img"); a.textContent = ""; };
    const ready = cachedMediaUrl(mxc, sz);
    if (ready) show(ready);
    else mediaUrl(mxc, sz).then((u) => { if (u) show(u); });
  }
  return a;
}
function userAvatar(userId, size = 36, room = null) {
  const m = room?.getMember(userId);
  const u = roomClient(room).getUser(userId);
  const name = m?.name || u?.displayName || profileCache.get(userId)?.displayname || userId;
  return avatarEl(userId, name, m?.getMxcAvatarUrl() || u?.avatarUrl || profileCache.get(userId)?.avatar_url, size);
}
function presenceOf(userId, c = client) {
  const u = c?.getUser(userId);
  if (!u) return "offline";
  if (u.presence === "online") return "online";
  if (u.presence === "unavailable") return /occup|busy|dnd/i.test(u.presenceStatusMsg || "") ? "busy" : "away";
  return "offline";
}
const PRESENCE_LABEL = { online: T("Online"), away: T("Away"), busy: T("Busy"), offline: T("Offline") };

// ======================================================================
//  Sign-in
// ======================================================================
/** Sign-in screen; adding = adding another account (Cancel button, empty fields). */
function showLogin({ adding = false } = {}) {
  $("#app").classList.add("hidden");
  $("#login").classList.remove("hidden");
  $("#l-cancel").classList.toggle("hidden", !adding);
  $("#login-form h2")?.remove();
  if (adding) $(".login-logo").after(el("h2", { style: { margin: "0 0 4px", fontSize: "18px" } }, T("Add an account")));
  $("#l-hs").value = adding ? "" : localStorage.getItem("pticha.lastHs") || CONFIG.defaultServer || "";
  $("#l-user").value = adding ? "" : localStorage.getItem("pticha.lastUser") || "";
  $("#l-pass").value = "";
  loginError("");
  $("#l-sso-box").classList.add("hidden");
  $("#l-sep").classList.add("hidden");
  $("#l-pw-box").classList.remove("hidden");
  if ($("#l-hs").value) probeServer();
  setTimeout(() => $("#l-hs").focus(), 50);
}
$("#l-cancel").addEventListener("click", () => { window.desktop?.loopbackCancel?.(); showApp(); });

/** Account to use for an action outside a room: the only one, the filtered one, or chosen by the user. */
async function pickAccount(title = T("With which account?")) {
  if (accounts.length <= 1) return accounts[0] || null;
  const filtered = accounts.find((a) => a.rec.id === prefs.accFilter);
  if (filtered) { useAccount(filtered); return filtered; }
  let chosen = activeAcc || accounts[0];
  const list = el("div", { class: "acc-pick" });
  const render = () => list.replaceChildren(...accounts.map((a) => {
    const u = a.client.getUser(a.me);
    return el("button", { type: "button", class: "acc-opt" + (a === chosen ? " on" : ""), style: { "--acc": a.rec.color }, onclick: () => { chosen = a; render(); } },
      avatarEl(a.me, u?.displayName || a.me, u?.avatarUrl, 28), el("span", {}, el("b", {}, accLabel(a)), el("small", {}, a.me)));
  }));
  render();
  const ok = await modal(title, list, [[T("Cancel"), "secondary", false], [T("Continue"), "primary", true]]);
  if (!ok) return null;
  useAccount(chosen);
  return chosen;
}

async function resolveHomeserver(input) {
  let hs = (input || "").trim();
  if (!hs) {
    const u = $("#l-user").value.trim();
    if (u.includes(":")) hs = u.split(":").slice(1).join(":");
  }
  if (!hs) throw new Error(T("Enter the server address"));
  if (/^https?:\/\//.test(hs)) return hs.replace(/\/$/, "");
  try {
    const conf = await sdk.AutoDiscovery.findClientConfig(hs);
    const url = conf["m.homeserver"]?.base_url;
    if (url && conf["m.homeserver"].state === "SUCCESS") return url.replace(/\/$/, "");
  } catch {}
  return "https://" + hs.replace(/\/$/, "");
}

function loginError(msg) {
  $("#l-error").textContent = msg;
  $("#l-error").classList.toggle("hidden", !msg);
}

let probeSeq = 0;
async function probeServer() {
  const seq = ++probeSeq;
  const box = $("#l-sso-box");
  loginError("");
  try {
    const hs = await resolveHomeserver($("#l-hs").value);
    const tmp = sdk.createClient({ baseUrl: hs });
    // 1) Native OIDC (delegated authentication, e.g. MAS + Keycloak) — same flow as Element
    let meta = null;
    try { meta = await tmp.getAuthMetadata(); } catch {}
    if (seq !== probeSeq) return;
    box.innerHTML = "";
    if (meta) {
      const host = new URL(meta.issuer).host;
      box.append(el("button", { type: "button", class: "btn primary", onclick: () => oauthLogin(hs, meta) }, T("Continue")),
        el("div", { class: "hint", style: { textAlign: "center", fontSize: "13px", color: "var(--text-muted)" } }, T("You will be redirected to {0} to sign in.", host)));
      if (meta.prompt_values_supported?.includes("create")) box.append(el("button", { type: "button", class: "btn secondary", onclick: () => oauthLogin(hs, meta, "create") }, T("Create an account")));
      box.classList.remove("hidden");
      // The server may also accept passwords through the classic API (e.g. Matrix Authentication Service with
      // passwords enabled, "m.login.password" in the login flows): offered below, OIDC stays the preferred way
      let pw = false;
      try { pw = (await tmp.loginFlows()).flows.some((f) => f.type === "m.login.password"); } catch {}
      if (seq !== probeSeq) return;
      $("#l-pw-box").classList.toggle("hidden", !pw);
      $("#l-sep").classList.toggle("hidden", !pw);
      return;
    }
    // 2) Classic sign-in: SSO (Synapse + identity provider) and/or password
    const { flows } = await tmp.loginFlows();
    if (seq !== probeSeq) return;
    const sso = flows.find((f) => f.type === "m.login.sso" || f.type === "m.login.cas");
    const pw = flows.some((f) => f.type === "m.login.password");
    if (sso) {
      const idps = sso.identity_providers?.length ? sso.identity_providers : [{ id: null, name: "SSO" }];
      for (const idp of idps) {
        const b = el("button", { type: "button", class: "btn " + (pw ? "secondary" : "primary"), onclick: () => ssoLogin(hs, idp.id) });
        if (idp.icon) { const u = tmp.mxcUrlToHttp(idp.icon, 40, 40, "crop", false, true, false); if (u) b.append(el("img", { src: u, alt: "" })); }
        b.append(idps.length === 1 && !idp.id ? T("Sign in with single sign-on (SSO)") : T("Continue with {0}", idp.name));
        box.append(b);
      }
    }
    box.classList.toggle("hidden", !sso);
    $("#l-pw-box").classList.toggle("hidden", !pw);
    $("#l-sep").classList.toggle("hidden", !(sso && pw));
    if (!sso && !pw) loginError(T("This server offers no supported sign-in method."));
  } catch (e) {
    if (seq !== probeSeq) return;
    box.classList.add("hidden");
    $("#l-sep").classList.add("hidden");
    $("#l-pw-box").classList.remove("hidden");
    if ($("#l-hs").value.trim()) loginError(T("Server unreachable: ") + (e.message || e));
  }
}
let probeTimer;
$("#l-hs").addEventListener("input", () => { clearTimeout(probeTimer); probeTimer = setTimeout(probeServer, 600); });
$("#l-hs").addEventListener("change", probeServer);

/** Opens an authentication page in the browser and waits for the return on 127.0.0.1. */
async function browserAuth(path, buildUrl) {
  const redirectUri = await window.desktop.loopbackStart(path);
  const url = await buildUrl(redirectUri);
  await window.desktop.openExternal(url);
  return { params: await window.desktop.loopbackWait(), redirectUri };
}
function waitUi(on) {
  $("#l-wait").classList.toggle("hidden", !on);
  $$("#l-sso-box button, #l-submit").forEach((b) => (b.disabled = on));
}

// ----- Classic SSO (Synapse oidc_providers / SAML / CAS) -----
/** Server without HTTPS (outside the local machine): credentials and messages would travel in clear. */
async function confirmInsecure(hs) {
  if (!isInsecureServer(hs)) return true;
  const u = new URL(hs);
  return confirmModal(T("Unencrypted connection"), T("The server {0} does not use HTTPS: your password and messages would travel unencrypted over the network. Continue anyway?", u.host), T("Continue"), true);
}

async function ssoLogin(hs, idpId) {
  if (!(await confirmInsecure(hs))) return;
  loginError("");
  waitUi(true);
  try {
    // Random path: a local program cannot guess the address to inject another token
    const { params } = await browserAuth("/pticha-sso/" + crypto.randomUUID(), (redirect) =>
      hs + "/_matrix/client/v3/login/sso/redirect" + (idpId ? "/" + encodeURIComponent(idpId) : "") + "?redirectUrl=" + encodeURIComponent(redirect));
    if (!params?.loginToken) return;
    const tmp = sdk.createClient({ baseUrl: hs });
    const res = await tmp.loginRequest({ type: "m.login.token", token: params.loginToken, initial_device_display_name: DEVICE_NAME });
    localStorage.setItem("pticha.lastHs", $("#l-hs").value);
    await finishLogin({ baseUrl: hs, userId: res.user_id, accessToken: res.access_token, deviceId: res.device_id });
  } catch (e) {
    loginError(e.data?.error || e.message || String(e));
  } finally { waitUi(false); }
}

// ----- Native OIDC (Matrix OAuth 2.0 API: discovery, dynamic registration, PKCE, refreshed tokens) -----
const OAUTH_REDIRECT_PATH = "/pticha-oauth";
function oauthClientUri(hs) {
  if (CONFIG.oauthClientUri) return CONFIG.oauthClientUri;
  const u = new URL(hs);
  return "https://" + u.hostname + "/";
}
async function oauthClientId(meta, hs, fresh = false) {
  const saved = JSON.parse(localStorage.getItem("pticha.oauthClients") || "{}");
  if (!fresh && saved[meta.issuer]) return saved[meta.issuer];
  if (CONFIG.oauthStaticClients?.[meta.issuer]) return CONFIG.oauthStaticClients[meta.issuer];
  if (!meta.registration_endpoint) throw new Error(T("The authorization server does not accept dynamic registration; set a fixed client ID in config.js."));
  const clientId = await sdk.OAuth2.registerClient(meta, {
    client_name: T("pticha"),
    client_uri: oauthClientUri(hs),
    application_type: "native",
    redirect_uris: ["http://127.0.0.1" + OAUTH_REDIRECT_PATH],
    token_endpoint_auth_method: "none",
  });
  saved[meta.issuer] = clientId;
  localStorage.setItem("pticha.oauthClients", JSON.stringify(saved));
  return clientId;
}
async function oauthLogin(hs, meta, prompt, retried = false) {
  if (!retried && !(await confirmInsecure(hs))) return;
  loginError("");
  waitUi(true);
  try {
    const clientId = await oauthClientId(meta, hs, retried);
    const oauth = new sdk.OAuth2(meta, { clientId });
    const state = crypto.randomUUID();
    const { params, redirectUri } = await browserAuth(OAUTH_REDIRECT_PATH, (redirect) => oauth.generateAuthorizationCodeGrantUrl(state, redirect, "query", prompt));
    if (!params) {
      // Abort: if the authorization server no longer knew this client, we register again on the next attempt
      const saved = JSON.parse(localStorage.getItem("pticha.oauthClients") || "{}");
      if (saved[meta.issuer] === clientId) { delete saved[meta.issuer]; localStorage.setItem("pticha.oauthClients", JSON.stringify(saved)); }
      return;
    }
    if (params.error) {
      if (params.error === "invalid_client" && !retried) { waitUi(false); return oauthLogin(hs, meta, prompt, true); }
      throw new Error(params.error === "access_denied" ? T("Sign-in refused.") : params.error_description || params.error);
    }
    if (params.state !== state) throw new Error(T("Unexpected authentication response (state)."));
    const tokens = await oauth.completeAuthorizationCodeGrant(params.code, redirectUri);
    const who = await sdk.createClient({ baseUrl: hs, accessToken: tokens.access_token }).whoami();
    localStorage.setItem("pticha.lastHs", $("#l-hs").value);
    await finishLogin({
      baseUrl: hs, userId: who.user_id, deviceId: who.device_id || oauth.context.deviceId,
      accessToken: tokens.access_token, refreshToken: tokens.refresh_token, oauthClientId: clientId, oauthIssuer: meta.issuer,
    });
  } catch (e) {
    console.error(e);
    loginError(e.data?.error || e.message || String(e));
  } finally { waitUi(false); }
}
$("#l-sso-cancel").addEventListener("click", () => window.desktop.loopbackCancel());

$("#login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  loginError("");
  const btn = $("#l-submit");
  btn.disabled = true;
  btn.textContent = T("Connecting…");
  try {
    const user = $("#l-user").value.trim();
    if (!user || !$("#l-pass").value) throw new Error(T("Enter your username and password."));
    const hs = await resolveHomeserver($("#l-hs").value);
    if (!(await confirmInsecure(hs))) return;
    const tmp = sdk.createClient({ baseUrl: hs });
    const identifier = user.includes("@") && !user.startsWith("@") ? { type: "m.id.thirdparty", medium: "email", address: user } : { type: "m.id.user", user };
    const res = await tmp.loginRequest({ type: "m.login.password", identifier, password: $("#l-pass").value, initial_device_display_name: DEVICE_NAME });
    localStorage.setItem("pticha.lastHs", $("#l-hs").value);
    localStorage.setItem("pticha.lastUser", user);
    $("#l-pass").value = "";
    await finishLogin({ baseUrl: hs, userId: res.user_id, accessToken: res.access_token, deviceId: res.device_id });
  } catch (e) {
    loginError(e.errcode === "M_FORBIDDEN" ? T("Incorrect username or password.") : e.data?.error || e.message || T("Sign-in failed"));
  } finally {
    btn.disabled = false;
    btn.textContent = T("Sign in");
  }
});

async function deleteLocalStores(rec, { media = false } = {}) {
  const names = [rec.cryptoPrefix + "::matrix-sdk-crypto", rec.cryptoPrefix + "::matrix-sdk-crypto-meta", rec.syncDb, "matrix-js-sdk:" + rec.syncDb];
  for (const n of names) await new Promise((r) => { const q = indexedDB.deleteDatabase(n); q.onsuccess = q.onerror = q.onblocked = () => r(); });
  if (media) await cacheClear();
}
/** Key (32 bytes) protected by the operating system, to encrypt the Matrix key database; null when unavailable. */
async function cryptoStoreKey() {
  const b64 = await window.desktop?.localKey?.("crypto-store").catch(() => null);
  return b64 ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : null;
}

function showApp() {
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
}

async function finishLogin(session) {
  const dup = accounts.find((a) => a.me === session.userId && a.client?.getHomeserverUrl().replace(/\/$/, "") === session.baseUrl.replace(/\/$/, ""));
  if (dup) {
    // Same account already signed in: close the session that was just opened
    try { await sdk.createClient({ baseUrl: session.baseUrl, accessToken: session.accessToken }).logout(true); } catch {}
    showApp();
    return toast(T("{0} is already signed in to pticha.", session.userId));
  }
  const rec = newRecord();
  await deleteLocalStores(rec);
  // Matrix key database encrypted on disk when the operating system protects the key
  rec.cryptoKeyed = !!(await cryptoStoreKey());
  records.push(rec);
  saveRecords();
  const acc = makeAcc(rec);
  await saveSession(acc, session);
  await startAccount(acc, { activate: true });
  goHome();
}

async function startAccount(acc, { activate = false } = {}) {
  showApp();
  const { rec, session } = acc;
  acc.me = session.userId;
  acc.shown = acc.caughtUp = false; acc.startMode = undefined;   // start-up steps (see the Sync event)
  let store;
  try { store = new sdk.IndexedDBStore({ indexedDB: window.indexedDB, localStorage: window.localStorage, dbName: rec.syncDb }); }
  catch { store = undefined; }
  const { oauthIssuer, ...clientOpts } = session;
  acc.client = sdk.createClient({
    ...clientOpts,
    // OIDC session: the SDK refreshes tokens by itself, we store the new ones
    onTokenRefresh: session.refreshToken ? ({ accessToken, refreshToken }) => { saveSession(acc, { ...acc.session, accessToken, refreshToken }); } : undefined,
    store,
    timelineSupport: true,
    cryptoCallbacks: {
      getSecretStorageKey: async ({ keys }) => (pendingRecoveryKey ? [Object.keys(keys)[0], pendingRecoveryKey] : null),
    },
  });
  if (!accounts.includes(acc)) accounts.push(acc);
  if (activate || !activeAcc) { activeAcc = null; useAccount(acc); }
  if (store) {
    try { await store.startup(); }
    catch (e) { console.warn("Local cache reset", e); await store.deleteAllData().catch(() => {}); await store.startup().catch(() => {}); }
  }
  try {
    const storageKey = rec.cryptoKeyed ? await cryptoStoreKey() : undefined;
    if (rec.cryptoKeyed && !storageKey) throw new Error(T("local protection key not found, sign in to this account again"));
    await acc.client.initRustCrypto({ useIndexedDB: true, cryptoDatabasePrefix: rec.cryptoPrefix, storageKey: storageKey || undefined });
  }
  catch (e) { console.error(e); toast(T("End-to-end encryption unavailable ({0}): {1}", accLabel(acc), e.message), true); }
  bindClientEvents(acc);
  await acc.client.startClient({ initialSyncLimit: 30, lazyLoadMembers: true, threadSupport: true, pendingEventOrdering: sdk.PendingEventOrdering.Detached });
  renderMe();
  renderSyncState();
  scheduleRoomList();
}

async function accountManagementUrl(action) {
  const meta = await client.getAuthMetadata();
  if (!meta.account_management_uri) throw new Error(T("The identity provider does not offer an account management page."));
  const u = new URL(meta.account_management_uri);
  if (action) { u.searchParams.set("action", action); u.searchParams.set("device_id", client.getDeviceId()); }
  return u.toString();
}
async function openAccountManagement() {
  try { await window.desktop.openExternal(await accountManagementUrl()); }
  catch (e) { toast(e.message, true); }
}

/** Signs one account out (the others stay signed in). */
async function logoutAccount(acc, { ask = true, remote = true } = {}) {
  if (!acc) return;
  if (ask && !(await confirmModal(T("Sign out"), T("Sign out of the account {0} ({1})? To read your encrypted messages on another device, keep your recovery key.", acc.me, accLabel(acc)), T("Sign out"), true))) return;
  if (remote) { try { await acc.client.logout(true); } catch {} }
  try { acc.client.stopClient(); } catch {}
  try { await acc.client.clearStores(); } catch {}
  const last = accounts.length <= 1;
  await deleteLocalStores(acc.rec, { media: last });
  localStorage.removeItem(acc.rec.sessionKey);
  localStorage.removeItem(INDEX_KEY);       // rebuilt on the next rendering with the remaining accounts
  localStorage.removeItem(acc.rec.nagKey);
  records = records.filter((r) => r.id !== acc.rec.id);
  saveRecords();
  if (last) return location.reload();          // last account: back to the sign-in screen
  accounts.splice(accounts.indexOf(acc), 1);
  if (prefs.accFilter === acc.rec.id) { prefs.accFilter = "all"; savePrefs(); }
  if (activeAcc === acc) { activeAcc = null; useAccount(accounts[0]); goHome(); }
  roomItemCache.clear();
  renderMe();
  renderSyncState();
  renderRoomList();
}
const logout = () => logoutAccount(activeAcc);
const logoutLocal = (acc = activeAcc) => logoutAccount(acc, { ask: false, remote: false });

// ======================================================================
//  Client events
// ======================================================================
let rlPending = false;
function scheduleRoomList() {
  if (rlPending) return;
  rlPending = true;
  requestAnimationFrame(() => { rlPending = false; renderRoomList(); });
}
let tlPending = false;
function scheduleTimeline() {
  if (tlPending) return;
  tlPending = true;
  requestAnimationFrame(() => { tlPending = false; renderTimeline(); refreshThreadView(); });
}

/** Does the room (or event) concern what is displayed? (same room AND same account) */
const isCurrent = (room) => !!room && room.roomId === currentRoomId && room.client === client;

let appVersion = "";
window.desktop?.appVersion?.().then((v) => { appVersion = String(v || ""); renderSyncState(); }).catch(() => {});

// New version: notice at the bottom of the list, with a link to the release page (nothing is installed by itself).
// "Later" hides it until the next version.
// Policies of the administrator (fleet deployment): e.g. new version notice turned off for everybody
let adminPolicies = {};
const policiesLoaded = (window.desktop?.policies?.() || Promise.resolve({})).then((p) => { adminPolicies = p || {}; }).catch(() => {});
async function checkUpdate() {
  const box = $("#update-note");
  await policiesLoaded;
  if (!prefs.updateCheck || adminPolicies.updateCheck === false || !window.desktop?.checkUpdate) return box.classList.add("hidden");
  const r = await window.desktop.checkUpdate().catch(() => null);
  if (!r?.version || localStorage.getItem("pticha.updateDismissed") === r.version) return box.classList.add("hidden");
  box.replaceChildren(el("span", { class: "un-text" }, T("pticha {0} is available", r.version)),
    el("button", { class: "btn small primary", onclick: () => window.desktop.openExternal(r.url) }, T("Download")),
    el("button", { class: "btn small secondary", onclick: () => { localStorage.setItem("pticha.updateDismissed", r.version); box.classList.add("hidden"); } }, T("Later")));
  box.classList.remove("hidden");
}
setTimeout(checkUpdate, 20000);
setInterval(checkUpdate, 6 * 3600e3);
function renderSyncState() {
  const s = $("#sync-state");
  if (!s) return;
  const down = accounts.filter((a) => a.syncState === "ERROR" || a.syncState === "RECONNECTING");
  s.className = "sb-footer" + (down.length ? " off" : "");
  s.innerHTML = down.length ? `<span class="dot"></span>${esc(T("Reconnecting: {0}…", down.map(accLabel).join(", ")))}`
    : multi() ? T("<span class=\"dot\"></span>{0} accounts connected", accounts.length) : T("<span class=\"dot\"></span>Connected to {0}", esc(accounts[0]?.client?.getDomain() || ""));
  if (appVersion) s.insertAdjacentHTML("beforeend", `<span class="sb-version" title="${esc(T("pticha version"))}">v${esc(appVersion)}</span>`);
}

function bindClientEvents(acc) {
  const c = acc.client;
  const cur = (roomId) => roomId === currentRoomId && c === client;
  c.on(sdk.ClientEvent.Sync, (state, prev, data) => {
    if (state !== prev) dbg.log(state === "ERROR" ? "error" : "info", "sync", `${accLabel(acc)}: ${prev || "—"} → ${state}`, data?.error ? data.error : "", data?.fromCache ? "(from the local cache)" : "");
    acc.syncState = state;
    // Start-up from the local cache (quick resume) or full sync: visible for diagnostics
    // (the SDK emits "PREPARED" from the cache, then again after the first network sync: we keep the first one)
    if (state === "PREPARED" && acc === accounts[0] && !acc.startMode) {
      acc.startMode = data?.fromCache ? "1" : "0";
      $("#sync-state")?.setAttribute("data-cache", acc.startMode);
    }
    renderSyncState();
    if (state === "PREPARED" || state === "SYNCING") {
      scheduleRoomList();
      // "PREPARED" arrives twice when a local cache exists (cache, then network catch-up):
      // each start-up action must run only once (otherwise duplicate requests, 429 refusals from the server)
      if (state === "PREPARED" && !acc.shown) {
        acc.shown = true;                       // first time: display (from the cache when possible, so immediate)
        if (acc === accounts[0]) syncThemeFromProfile();
        if (currentRoomId && acc === activeAcc) openRoom(currentRoomId, false, acc.rec.id);
      }
      if (state === "PREPARED" && !data?.fromCache && !acc.caughtUp) {
        acc.caughtUp = true;                    // network catch-up done: server state up to date
        if (!c.getAccountData(WELCOME_EVENT)) setTimeout(() => welcomeWizard(acc), 800);
        else if (acc === accounts[0]) setTimeout(whatsNewOnStart, 1500);
        setPresenceFor(acc, localStorage.getItem("pticha.presence") || "online");
        checkCryptoStatus(acc);
        joinGifLibraries(acc);
        setTimeout(() => checkServerNotifications(acc), 2500);
        checkServerAdmin(acc);
      }
    } else if (state === "ERROR" && data?.error?.errcode === "M_UNKNOWN_TOKEN") {
      toast(T("The session for {0} has expired, sign in to this account again.", acc.me), true);
      logoutLocal(acc);
    }
  });
  c.on(sdk.ClientEvent.Room, scheduleRoomList);
  c.on(sdk.ClientEvent.DeleteRoom, scheduleRoomList);
  c.on(sdk.RoomEvent.MyMembership, (room, membership) => {
    scheduleRoomList();
    if (!cur(room.roomId)) return;
    if (membership === "join") openRoom(room.roomId, false, acc.rec.id);
    else if (membership === "leave" || membership === "ban") goHome();
  });
  // name computed by the SDK after the state events: list and header of the open room (a new room showed "Empty room")
  c.on(sdk.RoomEvent.Name, (room) => { scheduleRoomList(); if (isCurrent(room)) renderRoomHeader(); });
  c.on(sdk.RoomEvent.Tags, (_e, room) => { scheduleRoomList(); if (cur(room.roomId)) renderRoomHeader(); });
  c.on(sdk.RoomEvent.AccountData, (ev) => { if (ev.getType() === "m.marked_unread") scheduleRoomList(); });
  c.on(sdk.ClientEvent.AccountData, (ev) => {
    if (ev.getType() === "m.direct") scheduleRoomList();
    if (ev.getType() === THEME_EVENT && acc === accounts[0]) syncThemeFromProfile();
    if ((ev.getType() === SECTIONS_EVENT || ev.getType() === SPACE_ORDER_EVENT) && acc === accounts[0]) scheduleRoomList();
  });
  c.on(sdk.RoomEvent.Receipt, (_ev, room) => { scheduleRoomList(); if (cur(room.roomId)) scheduleTimeline(); });
  c.on(sdk.RoomEvent.UnreadNotifications, scheduleRoomList);
  c.on(sdk.RoomEvent.Timeline, (ev, room, toStart, _removed, data) => {
    if (!room) return;
    scheduleRoomList();
    if (cur(room.roomId)) scheduleTimeline();
    // no notification for messages caught up at start-up (received while pticha was closed)
    if (!toStart && data?.liveEvent && acc.caughtUp) maybeNotify(ev, room);
  });
  c.on(sdk.ThreadEvent.New, (thread) => { if (cur(thread.roomId)) scheduleTimeline(); });
  c.on(sdk.ThreadEvent.Update, (thread) => { if (cur(thread.roomId)) scheduleTimeline(); });
  c.on(sdk.ThreadEvent.NewReply, (thread, ev) => {
    if (cur(thread.roomId)) scheduleTimeline();
    if (c.isInitialSyncComplete() && ev.getTs() > Date.now() - 60000) maybeNotify(ev, thread.room);
  });
  c.on(sdk.RoomEvent.LocalEchoUpdated, (_ev, room) => { if (cur(room.roomId)) scheduleTimeline(); });
  c.on(sdk.RoomEvent.Redaction, (_ev, room) => { if (cur(room.roomId)) scheduleTimeline(); });
  c.on(sdk.MatrixEventEvent.Decrypted, (ev) => {
    if (ev.isDecryptionFailure()) dbg.log("warn", "crypto", `${accLabel(acc)}: unable to decrypt ${ev.getId()} in ${ev.getRoomId()}`, ev.decryptionFailureReason || "");
    if (cur(ev.getRoomId())) scheduleTimeline();
    scheduleRoomList();
  });
  c.on(sdk.MatrixEventEvent.Replaced, (ev) => { if (cur(ev.getRoomId())) scheduleTimeline(); });
  c.on(sdk.RoomStateEvent.Events, (ev) => {
    if (ev.getType() === "m.room.encryption" || ev.getType() === "m.space.child") scheduleRoomList();       // padlock, rooms of a space
    if (cur(ev.getRoomId())) { renderRoomHeader(); scheduleTimeline(); }
  });
  c.on(sdk.RoomMemberEvent.Typing, (_ev, member) => { if (cur(member.roomId)) mainComposer?.renderTyping(); });
  // requests to join: banner of the open room updated when one arrives, is accepted or declined
  c.on(sdk.RoomMemberEvent.Membership, (_ev, member) => { if (cur(member.roomId)) { const r = c.getRoom(member.roomId); if (r) renderKnockBanner(r); } });
  c.on(sdk.UserEvent.Presence, () => { scheduleRoomList(); if (currentRoomId && c === client) renderRoomHeader(); });
  c.on(sdk.UserEvent.AvatarUrl, (_e, u) => { if (u.userId === acc.me) renderMe(); });
  c.on(sdk.UserEvent.DisplayName, (_e, u) => { if (u.userId === acc.me) renderMe(); });
  c.on(CryptoEvent.VerificationRequestReceived, (req) => onVerificationRequest(req, acc));
}

function eventPreviewText(ev) {
  if (!ev) return "";
  if (ev.isRedacted()) return T("Message deleted");
  if (ev.isDecryptionFailure()) return T("Encrypted message");
  if (ev.getType() === "m.room.encrypted") return T("Encrypted message");
  if (ev.getType() === "m.sticker") return /gif/i.test(ev.getContent().info?.mimetype || "") ? "GIF" : T("Sticker");
  if (isPollStart(ev.getType())) return T("Poll: ") + (parsePoll(ev.getContent())?.question || "");
  const c = ev.getContent();
  switch (c.msgtype) {
    case "m.image": return /gif/i.test(c.info?.mimetype || "") ? "GIF" : T("Image");
    case "m.video": return T("Video");
    case "m.audio": return T("Voice message");
    case "m.file": return T("File: ") + (c.body || "");
    case "m.emote": return "* " + (ev.sender?.name || "") + " " + (c.body || "");
  }
  return stripPlainReplyFallback(c.body || "").replace(/\s+/g, " ");
}

// ----- Notifications with a reply -----
// macOS: native notification with a reply field. Windows / Linux, "quick reply" option: pticha's own notification
// window (it does not follow the system's do-not-disturb mode, hence an option). Otherwise the system notification.
const notifTargets = new Map();                     // notification id → { accId, roomId, threadId }
const useQuickReply = () => window.desktop?.platform !== "darwin" && !!prefs.quickReply && !!window.desktop?.notify;
function showMessageNotification(acc, room, ev, title, body) {
  const mac = window.desktop?.platform === "darwin";
  if (window.desktop?.notify && (mac || useQuickReply())) {
    const id = crypto.randomUUID();
    notifTargets.set(id, { accId: acc.rec.id, roomId: room.roomId, threadId: ev.threadRootId || null });
    if (notifTargets.size > 50) notifTargets.delete(notifTargets.keys().next().value);
    const name = ev.sender?.name || ev.getSender();
    window.desktop.notify({
      id, title, body, initial: initials(name).toUpperCase(), color: colorFor(ev.getSender()),
      canReply: room.currentState.maySendMessage(acc.me), mode: mac ? "native" : "popup",
      labels: { reply: T("Reply…"), send: T("Send"), markRead: T("Mark as read"), open: T("Open the conversation"), close: T("Close") },
    });
    return;
  }
  const n = new Notification(title, { body, silent: true });
  n.onclick = () => { window.desktop?.focus(); openRoom(room.roomId, true, acc.rec.id); };
}
const notifTarget = (id) => {
  const t = notifTargets.get(id);
  const acc = t && accounts.find((a) => a.rec.id === t.accId);
  const room = acc?.client.getRoom(t.roomId);
  return room ? { ...t, acc, room } : null;
};
/** Text typed outside the composer (notification reply): same formatting as the composer (shortcodes, @room, markdown). */
function textContent(text) {
  const prepared = prepareOutgoing(text, SHORTCODES, { emoticons: prefs.emoticons });
  const content = { msgtype: "m.text", body: prepared.text, "m.mentions": prepared.roomMention ? { room: true } : {} };
  const html = toHtml(prepared.text);
  if (isFormatted(prepared.text, html)) { content.format = "org.matrix.custom.html"; content.formatted_body = html; }
  return content;
}
window.desktop?.onNotificationClick?.((id) => {
  const t = notifTarget(id);
  if (!t) return;
  openRoom(t.roomId, true, t.accId);
  if (t.threadId) setTimeout(() => openThread(t.threadId), 300);
});
window.desktop?.onNotificationRead?.((id) => { const t = notifTarget(id); if (t) markRead(t.room, true); });
window.desktop?.onNotificationReply?.(async ({ id, text }) => {
  const t = notifTarget(id);
  if (!t || !text.trim()) return;
  try {
    await t.acc.client.sendMessage(t.roomId, t.threadId, textContent(text.trim()));
    markRead(t.room, true);
    dbg.log("info", "send", `${accLabel(t.acc)}: reply from a notification sent`);
  } catch (e) {
    dbg.log("error", "send", e);
    toast(T("The reply could not be sent: {0}", e.data?.error || e.message), true);
    try { new Notification(T("Reply not sent"), { body: roomName(t.room) }); } catch {}
  }
});

function maybeNotify(ev, room) {
  if (!prefs.notifications && !prefs.sound) return;
  const acc = accOf(room);
  if (!acc || ev.getSender() === acc.me) return;
  if (!["m.room.message", "m.room.encrypted", "m.sticker"].includes(ev.getType())) return;
  if (isCurrent(room) && document.hasFocus()) return;
  const go = () => {
    // (content read here: an encrypted message is only readable once decrypted)
    const mentioned = (a) => isDirectMention(ev.getContent(), a.me, room.getMember(a.me)?.name);
    // "Busy": neither window nor sound, except a direct mention or a direct message
    if (notificationsMuted(localStorage.getItem("pticha.presence"), { directMention: mentioned(acc), directMessage: isDM(room) })) return;
    // Room shared by several accounts: a single notification (from the preferred account for this room),
    // unless this account, and not the preferred one, is the one mentioned
    const owner = dedupeOwner(room.roomId);
    if (owner !== acc && !(mentioned(acc) && !mentioned(owner))) return;
    const actions = acc.client.getPushActionsForEvent(ev, true);
    if (!actions?.notify) return;
    if (prefs.sound && actions.tweaks?.sound !== undefined || prefs.sound && isDM(room)) chime();
    if (!prefs.notifications) return;
    const name = ev.sender?.name || ev.getSender();
    const title = (isDM(room) ? name : `${name} · ${roomName(room)}`) + (multi() ? ` (${accLabel(acc)})` : "");
    showMessageNotification(acc, room, ev, title, eventPreviewText(ev).slice(0, 200));
  };
  if (ev.isEncrypted() && (ev.isBeingDecrypted() || ev.getType() === "m.room.encrypted")) setTimeout(go, 700);
  else go();
}

// ======================================================================
//  Rooms: helpers
// ======================================================================
const directMap = (c = client) => c.getAccountData("m.direct")?.getContent() || {};
// "room → partner" index of direct messages, per account
const dmIndexCache = new WeakMap();
function dmIndex(c = client) {
  const ev = c.getAccountData("m.direct");
  let cached = dmIndexCache.get(c);
  if (!cached || cached.ev !== ev) {
    const byRoom = new Map();
    for (const [uid, ids] of Object.entries(ev?.getContent() || {})) for (const id of ids || []) byRoom.set(id, uid);
    cached = { ev, byRoom };
    dmIndexCache.set(c, cached);
  }
  return cached.byRoom;
}
const roomClient = (room) => room?.client || client;
const myId = (room) => room?.myUserId || me;
function isDM(room) {
  if (dmIndex(roomClient(room)).has(room.roomId)) return true;
  if (room.getMyMembership() === "invite") return !!room.getMember(myId(room))?.getDMInviter();
  return false;
}
function dmPartner(room) {
  return dmIndex(roomClient(room)).get(room.roomId) || room.getMember(myId(room))?.getDMInviter() || room.guessDMUserId();
}
function roomName(room) {
  const n = room.name;
  if (!isDM(room) || !/^@|^Empty room/.test(n)) return n;
  const uid = dmPartner(room);
  if (!uid) return n;
  if (!profileCache.has(uid)) {
    profileCache.set(uid, null);
    roomClient(room).getProfileInfo(uid).then((p) => { profileCache.set(uid, p); scheduleRoomList(); if (isCurrent(room)) renderRoomHeader(); }).catch(() => {});
  }
  return profileCache.get(uid)?.displayname || uid;
}
function roomAvatar(room, size = 36) {
  if (isDM(room)) {
    const uid = dmPartner(room);
    const m = room.getMember(uid);
    return avatarEl(uid, roomName(room), m?.getMxcAvatarUrl() || roomClient(room).getUser(uid)?.avatarUrl || profileCache.get(uid)?.avatar_url || room.getMxcAvatarUrl(), size);
  }
  return avatarEl(room.roomId, roomName(room), room.getMxcAvatarUrl(), size);
}
const isPublic = (room) => room.getJoinRule() === "public";
// Padlock = end-to-end encrypted (the room info panel says the same); public / private is shown in the room info
function roomTypeIcon(room, size = 16) {
  if (isDM(room)) return null;
  const enc = room.hasEncryptionStateEvent();
  return el("span", { class: "sb-icon", title: enc ? T("End-to-end encrypted") : T("Not encrypted"), html: icon(enc ? "hash-lock" : "hash", size) });
}
const MESSAGE_TYPES = new Set(["m.room.message", "m.room.encrypted", "m.sticker", ...POLL_START]);
const isMessageEvent = (ev) => MESSAGE_TYPES.has(ev.getType()) && !ev.isRelation("m.replace");
function lastMessage(room) {
  const evs = room.getLiveTimeline().getEvents();
  let best = null;
  for (let i = evs.length - 1; i >= 0; i--) if (isMessageEvent(evs[i])) { best = evs[i]; break; }
  for (const t of room.getThreads()) {
    const r = t.replyToEvent;
    if (r && (!best || r.getTs() > best.getTs())) best = r;
  }
  return best;
}
function lastActivity(room) {
  const m = lastMessage(room);
  if (m) return m.getTs();
  const evs = room.getLiveTimeline().getEvents();
  return evs.length ? evs[evs.length - 1].getTs() : 0;
}
const markedUnread = (room) => !!(room.getAccountData("m.marked_unread")?.getContent()?.unread || room.getAccountData("com.famedly.marked_unread")?.getContent()?.unread);

/**
 * Unread messages that notify nobody (account or room set to "mentions only": the server counts nothing).
 * The room still shows in bold with a dot, like in other clients; not for a room whose notifications are off.
 */
function unseenActivity(room) {
  if (roomNotifLevel(room) === "mute") return false;
  const my = roomClient(room).getUserId();
  const evs = room.getLiveTimeline().getEvents();
  for (let i = evs.length - 1; i >= 0; i--) {
    const e = evs[i];
    if (!isMessageEvent(e) || e.getId()?.startsWith("~")) continue;
    return e.getSender() !== my && !room.hasUserReadEvent(my, e.getId());
  }
  return false;
}
function unreadInfo(room) {
  const total = room.getUnreadNotificationCount(sdk.NotificationCountType.Total) || 0;
  const highlight = room.getUnreadNotificationCount(sdk.NotificationCountType.Highlight) || 0;
  const threads = room.hasThreadUnreadNotification?.() ? 1 : 0;
  const marked = markedUnread(room);
  const activity = !total && unseenActivity(room);
  const variant = highlight ? "danger" : threads && total ? "primary" : "secondary";
  return { total, highlight, threads, marked, activity, variant, any: total > 0 || marked || activity };
}

function roomNotifLevel(room) {
  const c = roomClient(room), roomId = room.roomId;
  const over = c.pushRules?.global?.override?.find((r) => r.rule_id === roomId);
  if (over && over.enabled !== false && !over.actions?.includes("notify")) return "mute";
  const rr = c.pushRules?.global?.room?.find((r) => r.rule_id === roomId);
  if (rr && rr.enabled !== false && !rr.actions?.includes("notify")) return "mentions";
  return "all";
}
async function setRoomNotifLevel(room, level) {
  const c = roomClient(room), roomId = room.roomId;
  const del = async (kind) => { try { await c.deletePushRule("global", kind, roomId); } catch {} };
  await del("override"); await del("room");
  if (level === "mute") await c.addPushRule("global", "override", roomId, { conditions: [{ kind: "event_match", key: "room_id", pattern: roomId }], actions: [] });
  if (level === "mentions") await c.addPushRule("global", "room", roomId, { actions: [] });
  await c.getPushRules().then((r) => { c.pushRules = r; }).catch(() => {});
  scheduleRoomList();
}

// ======================================================================
//  Sidebar
// ======================================================================
function renderRoomList() { return timed("roomList", renderRoomListImpl); }
const roomItemCache = new Map();
const sectionCache = new Map();
/** Account used for a room joined by several accounts (last used, otherwise the first one). */
function dedupeOwner(roomId) {
  const pref = JSON.parse(localStorage.getItem("pticha.roomAccount") || "{}")[roomId];
  const having = accounts.filter((a) => ["join", "invite"].includes(a.client?.getRoom(roomId)?.getMyMembership()));
  const id = chooseOwner(pref, having.map((a) => a.rec.id));
  return having.find((a) => a.rec.id === id) || null;
}
/** Rooms of every account (according to the filter), one copy per room. */
function mergedRooms(filterId = prefs.accFilter || "all") {
  const byId = new Map();
  for (const acc of accounts) {
    if (!acc.client || (filterId !== "all" && acc.rec.id !== filterId)) continue;
    for (const r of acc.client.getVisibleRooms()) {
      if (!["join", "invite"].includes(r.getMyMembership()) || (r.isSpaceRoom() && r.getMyMembership() === "join") || isPackLibrary(r)) continue;
      if (!byId.has(r.roomId)) byId.set(r.roomId, []);
      byId.get(r.roomId).push(acc);
    }
  }
  const out = [];
  for (const [roomId, accs] of byId) {
    const owner = accs.includes(dedupeOwner(roomId)) ? dedupeOwner(roomId) : accs[0];
    out.push({ room: owner.client.getRoom(roomId), accs });
  }
  return out;
}

// ----- Spaces: bar on the left of the list; a space filters the list to its rooms (sub-spaces included) -----
/** Spaces joined by the accounts of the filter: Map space ID → room (one copy). */
function joinedSpaces(filterId = prefs.accFilter || "all") {
  const out = new Map();
  for (const acc of accounts) {
    if (!acc.client || (filterId !== "all" && acc.rec.id !== filterId)) continue;
    for (const r of acc.client.getRooms()) if (r.isSpaceRoom() && r.getMyMembership() === "join" && !out.has(r.roomId)) out.set(r.roomId, r);
  }
  return out;
}
/** Children of a space, as known by the first account that has joined it. */
function childrenOfSpace(spaceId) {
  for (const acc of accounts) {
    const r = acc.client?.getRoom(spaceId);
    if (r?.getMyMembership() !== "join") continue;
    return spaceChildren(r.currentState.getStateEvents("m.space.child").map((e) => ({ stateKey: e.getStateKey(), content: e.getContent(), ts: e.getTs() }))).map((c) => c.id);
  }
  return [];
}
const isSpaceId = (id) => accounts.some((a) => a.client?.getRoom(id)?.isSpaceRoom());
const spaceOrderClient = () => accounts[0]?.client;
/** Selected space (room object), or null for "Home" (every conversation). */
function currentSpace(spaces = joinedSpaces()) {
  return (prefs.space && spaces.get(prefs.space)) || null;
}
/** Does a conversation belong to a space? Its rooms, sub-spaces included; a direct message with one of its members. */
function spaceMatcher(space) {
  const rooms = roomsInSpace(space.roomId, childrenOfSpace, isSpaceId);
  return (room) => rooms.has(room.roomId) || (isDM(room) && space.getMember(dmPartner(room))?.membership === "join");
}
function selectSpace(id) {
  prefs.space = id || "";
  savePrefs();
  renderRoomList();
}
function orderedSpaces(spaces) {
  const top = topLevelSpaces([...spaces.keys()], childrenOfSpace);
  const saved = normalizeSpaceOrder(spaceOrderClient()?.getAccountData(SPACE_ORDER_EVENT)?.getContent());
  return orderSpaces(top, saved, (id) => roomName(spaces.get(id)));
}
async function saveSpaceOrder(order) {
  try { await spaceOrderClient().setAccountData(SPACE_ORDER_EVENT, { order }); }
  catch (e) { toast(e.data?.error || e.message, true); }
  renderRoomList();
}
let dragSpaceId = null;
function renderSpaceBar(items) {
  const bar = $("#space-bar");
  const spaces = joinedSpaces();
  // no space, or bar hidden by the user (Display menu, Preferences): every conversation is shown
  if (!spaces.size || !prefs.spacesBar) { bar.classList.add("hidden"); bar.replaceChildren(); if (prefs.space) { prefs.space = ""; savePrefs(); } return; }
  bar.classList.remove("hidden");
  const order = orderedSpaces(spaces);
  const count = (match) => aggregateUnread(items.filter(({ room }) => match(room)).map(({ room }) => unreadInfo(room)));
  const button = (id, label, avatar, counts) => {
    const on = (prefs.space || "") === id;
    // name read by screen readers: a hidden text (name and unread count); the avatar initials and the badge are not read
    avatar.setAttribute("aria-hidden", "true");
    const b = el("button", { type: "button", class: "space-btn" + (on ? " on" : ""), title: label, "aria-pressed": String(on), onclick: () => selectSpace(id) },
      avatar, el("span", { class: "sr-only" }, label + (counts.total ? ", " + tp(counts.total, "{0} unread", "{0} unread") : "")));
    if (counts.total) b.append(el("span", { class: "badge " + (counts.hl ? "danger" : "secondary"), "aria-hidden": "true" }, badgeLabel(counts.total)));
    return b;
  };
  const home = button("", T("Home"), el("span", { class: "space-home", html: icon("home", 22) }), count(() => true));
  const nodes = order.map((id) => {
    const space = spaces.get(id);
    const owner = accOf(space);
    const av = avatarEl(space.roomId, roomName(space), space.getMxcAvatarUrl(), 40);
    if (multi() && owner) av.style.boxShadow = `0 0 0 2px var(--bg-sidebar), 0 0 0 4px ${owner.rec.color}`;
    const b = button(id, roomName(space), av, count(spaceMatcher(space)));
    b.draggable = true;
    b.addEventListener("contextmenu", (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, spaceMenuItems(space)); });
    b.addEventListener("dragstart", (e) => { dragSpaceId = id; e.dataTransfer.effectAllowed = "move"; });
    b.addEventListener("dragend", () => { dragSpaceId = null; });
    b.addEventListener("dragover", (e) => { if (dragSpaceId && dragSpaceId !== id) { e.preventDefault(); b.classList.add("drop"); } });
    b.addEventListener("dragleave", () => b.classList.remove("drop"));
    b.addEventListener("drop", (e) => { e.preventDefault(); b.classList.remove("drop"); if (dragSpaceId && dragSpaceId !== id) saveSpaceOrder(moveSpace(order, dragSpaceId, id)); });
    return b;
  });
  bar.replaceChildren(home, el("div", { class: "space-sep", role: "separator" }), ...nodes);
  bar.oncontextmenu = (e) => { if (e.target === bar) { e.preventDefault(); showMenu(e.clientX, e.clientY, [{ icon: "eye", label: T("Hide the spaces bar"), action: () => setSpacesBar(false) }]); } };
  home.addEventListener("contextmenu", (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [{ icon: "eye", label: T("Hide the spaces bar"), action: () => setSpacesBar(false) }]); });
}
function setSpacesBar(on) {
  prefs.spacesBar = on;
  savePrefs();
  renderRoomList();
  if (!on) toast(T("Spaces bar hidden: Display menu → Spaces bar to show it again."), "ok");
}
const canEditSpace = (space) => space.currentState.maySendStateEvent("m.space.child", accOf(space)?.me);
const serverOf = (c) => c.getDomain() || c.getUserId().split(":").slice(1).join(":");
/** Adds a room to a space (child event; parent event in the room when allowed). */
async function addToSpace(space, roomId) {
  const c = roomClient(space);
  await c.sendStateEvent(space.roomId, "m.space.child", { via: [serverOf(c)] }, roomId);
  const room = c.getRoom(roomId);
  if (room?.currentState.maySendStateEvent("m.space.parent", c.getUserId())) {
    await c.sendStateEvent(roomId, "m.space.parent", { via: [serverOf(c)], canonical: true }, space.roomId).catch(() => {});
  }
}
async function removeFromSpace(space, room) {
  const c = roomClient(space);
  try {
    await c.sendStateEvent(space.roomId, "m.space.child", {}, room.roomId);                // an empty child event removes it
    if (room.currentState.getStateEvents("m.space.parent", space.roomId) && room.currentState.maySendStateEvent("m.space.parent", c.getUserId()))
      await c.sendStateEvent(room.roomId, "m.space.parent", {}, space.roomId).catch(() => {});
    toast(T("“{0}” removed from the space", roomName(room)), "ok");
  } catch (e) { toast(e.data?.error || e.message, true); }
}
/** Rooms of the account, not yet in the space, to add (several at once). */
async function addRoomsToSpaceModal(space) {
  const c = roomClient(space);
  const inside = new Set(childrenOfSpace(space.roomId));
  const rooms = c.getRooms().filter((r) => r.getMyMembership() === "join" && r.roomId !== space.roomId && !inside.has(r.roomId) && !isPackLibrary(r)
    && (!r.isSpaceRoom() || !roomsInSpace(r.roomId, childrenOfSpace, isSpaceId).has(space.roomId)))
    .sort((a, b) => roomName(a).localeCompare(roomName(b)));
  const filter = el("input", { type: "search", placeholder: T("Search for a conversation"), "aria-label": T("Search for a conversation") });
  const boxes = rooms.map((r) => ({ r, cb: el("input", { type: "checkbox", value: r.roomId }) }));
  const list = el("div", { class: "space-add-list" }, boxes.map(({ r, cb }) => el("label", { class: "check space-add-row" }, cb, roomAvatar(r, 24),
    el("span", {}, (r.isSpaceRoom() ? T("Space: ") : "") + roomName(r)))));
  if (!rooms.length) list.append(el("div", { class: "empty" }, T("Every room is already in this space.")));
  filter.addEventListener("input", () => { const q = filter.value.trim().toLowerCase(); for (const { r, cb } of boxes) cb.closest("label").hidden = !!q && !roomName(r).toLowerCase().includes(q); });
  const ok = await modal(T("Add rooms to “{0}”", roomName(space)), [filter, list], [[T("Cancel"), "secondary", null], [T("Add"), "primary", true]], { wide: true });
  if (!ok) return;
  const chosen = boxes.filter(({ cb }) => cb.checked).map(({ r }) => r.roomId);
  let n = 0;
  for (const id of chosen) { try { await addToSpace(space, id); n++; } catch (e) { toast(e.data?.error || e.message, true); } }
  if (n) toast(tp(n, "{0} room added to the space", "{0} rooms added to the space"), "ok");
}
/** New space: name, topic, private (invitation) or public; then selected in the bar. */
async function createSpaceModal() {
  if (!(await pickAccount(T("Create a space: on which account?")))) return;
  const name = el("input", { placeholder: T("Company, team, project…"), "aria-label": T("Name") });
  const topic = el("input", { placeholder: T("Optional"), "aria-label": T("Topic") });
  const priv = el("input", { type: "checkbox", checked: true });
  const ok = await modal(T("Create a space"), [
    el("p", { class: "hint" }, T("A space groups rooms (and other spaces): its members find them in one place.")),
    el("label", {}, T("Name"), name), el("label", {}, T("Topic"), topic),
    el("label", { class: "check" }, priv, el("span", {}, T("Private"), el("div", { class: "hint" }, T("Only invited people can join.")))),
  ], [[T("Cancel"), "secondary", null], [T("Create"), "primary", () => (name.value.trim() ? true : (toast(T("Enter a name"), true), KEEP))]]);
  if (!ok) return;
  try {
    const { room_id } = await client.createRoom({ name: name.value.trim(), topic: topic.value.trim() || undefined, preset: priv.checked ? "private_chat" : "public_chat",
      visibility: "private", creation_content: { type: "m.space" },
      // in a space, only moderators write (its content is the list of rooms, not messages)
      power_level_content_override: { events_default: 100, invite: priv.checked ? 50 : 0 } });
    let tries = 0;
    const wait = () => (joinedSpaces().has(room_id) ? selectSpace(room_id) : ++tries < 150 && setTimeout(wait, 200));
    wait();
  } catch (e) { toast(e.data?.error || e.message, true); }
}
function spaceMenuItems(space) {
  return [
    { icon: "check", label: T("Mark as read"), action: () => markSpaceRead(space) },
    { icon: "eye", label: T("Hide the spaces bar"), action: () => setSpacesBar(false) },
    { icon: "directory", label: T("Browse the space"), action: () => browseSpace(space) },
    canEditSpace(space) ? { icon: "plus", label: T("Add existing rooms…"), action: () => addRoomsToSpaceModal(space) } : null,
    canEditSpace(space) ? { icon: "user", label: T("Invite to the space"), action: () => { useAccount(accOf(space)); inviteModal(space.roomId); } } : null,
    "-",
    { icon: "door", label: T("Leave the space"), danger: true, action: () => leaveRoom(space) },
  ];
}
function markSpaceRead(space) {
  const match = spaceMatcher(space);
  let n = 0;
  for (const { room } of mergedRooms("all")) if (match(room) && unreadInfo(room).any) { markRead(room, true); n++; }
  toast(n ? tp(n, "{0} conversation marked as read", "{0} conversations marked as read") : T("Everything is already read"), "ok");
}
/** Next / previous space of the bar ("Home" first). */
function stepSpace(dir) {
  if (!prefs.spacesBar) return;
  const ids = ["", ...orderedSpaces(joinedSpaces())];
  if (ids.length < 2) return;
  const i = Math.max(0, ids.indexOf(prefs.space || ""));
  selectSpace(ids[(i + dir + ids.length) % ids.length]);
}
/** Rooms and sub-spaces of a space (server hierarchy): join or open them. */
async function browseSpace(space) {
  const c = roomClient(space);
  const list = el("div", { class: "space-browse" });
  const more = el("button", { class: "btn secondary small hidden" }, T("Load more"));
  let token, via = new Map();
  const row = (r) => {
    const joined = c.getRoom(r.room_id)?.getMyMembership() === "join";
    const isSub = r.room_type === "m.space";
    const name = r.name || r.canonical_alias || r.room_id;
    return el("div", { class: "dir-row" }, avatarEl(r.room_id, name, r.avatar_url, 36),
      el("div", { class: "mn" }, el("div", {}, (isSub ? T("Space: ") : "") + name),
        el("div", {}, tp(r.num_joined_members || 0, "{0} member{1}", "{0} members{1}", r.topic ? " · " + r.topic : ""))),
      el("button", { class: "btn small " + (joined ? "secondary" : "primary"), onclick: async () => {
        closeTopModal();
        if (joined) return isSub ? selectSpace(r.room_id) : openRoom(r.room_id, true, accOf(space)?.rec.id);
        useAccount(accOf(space));
        if (r.join_rule === "knock") return askToJoin(r.room_id, via.get(r.room_id) || []);
        await joinAndOpen(r.room_id, { via: via.get(r.room_id) || [] });
      } }, joined ? T("Open") : r.join_rule === "knock" ? T("Ask to join") : T("Join")));
  };
  const load = async () => {
    more.disabled = true;
    try {
      const res = await c.getRoomHierarchy(space.roomId, 50, 5, false, token);
      for (const r of res.rooms) for (const ch of r.children_state || []) if (Array.isArray(ch.content?.via)) via.set(ch.state_key, ch.content.via.slice(0, 5));
      list.append(...res.rooms.filter((r) => r.room_id !== space.roomId).map(row));
      if (!list.children.length) list.append(el("div", { class: "empty" }, T("This space has no rooms yet.")));
      token = res.next_batch;
      more.classList.toggle("hidden", !token);
    } catch (e) { list.append(el("div", { class: "error" }, e.data?.error || e.message)); }
    more.disabled = false;
  };
  more.addEventListener("click", load);
  load();
  modal(T("Space “{0}”", roomName(space)), [space.currentState.getStateEvents("m.room.topic", "")?.getContent().topic ? el("p", { class: "hint" }, space.currentState.getStateEvents("m.room.topic", "").getContent().topic) : null, list, more], [[T("Close"), "primary", null]], { wide: true });
}

function renderAccountFilter() {
  const box = $("#acc-filter");
  if (!multi()) { box.classList.add("hidden"); if (prefs.accFilter && prefs.accFilter !== "all") { prefs.accFilter = "all"; savePrefs(); } return; }
  const all = mergedRooms("all");
  const count = (items) => aggregateUnread(items.map(({ room }) => unreadInfo(room)));
  const chip = (id, label, color, counts) => {
    const on = (prefs.accFilter || "all") === id;
    const acc = accounts.find((a) => a.rec.id === id);
    const b = el("button", { class: "acc-chip" + (on ? " on" : ""), style: { "--acc": color }, title: id === "all" ? T("All accounts") : label + " — " + T("right-click: name and colour"),
      onclick: () => { prefs.accFilter = id; savePrefs(); renderAccountFilter(); renderRoomList(); } }, el("span", { class: "acc-label" }, label));
    if (acc) b.addEventListener("contextmenu", (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [{ icon: "edit", label: T("Name and colour…"), action: () => accountModal(acc) }]); });
    if (counts.total) b.append(el("span", { class: "acc-count" + (counts.hl ? " hl" : "") }, badgeLabel(counts.total, counts.hl)));
    return b;
  };
  box.replaceChildren(chip("all", T("All"), "var(--text-strong)", count(all)),
    ...accounts.map((a) => chip(a.rec.id, accLabel(a), a.rec.color, count(all.filter((x) => x.room.client === a.client || x.accs.includes(a)).map((x) => ({ room: a.client.getRoom(x.room.roomId) })).filter((x) => x.room)))));
  box.classList.remove("hidden");
}

function renderRoomListImpl() {
  if (!accounts.length) return;
  // No partial rendering while the cache loads (rooms added one by one): the index stays displayed
  if (!listGateOpen()) return;
  renderAccountFilter();
  const allItems = mergedRooms();
  renderSpaceBar(allItems);
  const space = currentSpace();
  const inSpace = space ? spaceMatcher(space) : null;
  // invitations stay visible in every space
  const items = inSpace ? allItems.filter(({ room }) => room.getMyMembership() === "invite" || inSpace(room)) : allItems;
  // Information computed once per room and per rendering
  const infos = new Map();
  for (const { room: r, accs } of items) {
    const last = lastMessage(r);
    const evs = r.getLiveTimeline().getEvents();
    infos.set(r, { last, accs, name: roomName(r), dm: isDM(r), u: unreadInfo(r), invite: r.getMyMembership() === "invite",
      ts: last ? last.getTs() : evs.length ? evs[evs.length - 1].getTs() : 0 });
  }
  const rooms = items.map((x) => x.room);
  const cmp = prefs.sort === "alpha" ? (a, b) => infos.get(a).name.localeCompare(infos.get(b).name, "fr") : (a, b) => infos.get(b).ts - infos.get(a).ts;
  const invites = [], unread = [], fav = [], chans = [], dms = [], all = [];
  const sections = userSections();
  const inSection = new Map();                     // section → rooms (order chosen by hand)
  for (const r of rooms) {
    const i = infos.get(r);
    const sec = i.invite ? null : sectionOf(sections, r.roomId);
    if (i.invite) invites.push(r);
    else if (prefs.groupUnread && i.u.any) unread.push(r);
    else if (sec) { if (!inSection.has(sec.id)) inSection.set(sec.id, []); inSection.get(sec.id).push(r); }
    else if (prefs.groupFav && r.tags["m.favourite"]) fav.push(r);
    else if (!prefs.groupType) all.push(r);
    else if (i.dm) dms.push(r);
    else chans.push(r);
  }
  [invites, unread, fav, chans, dms, all].forEach((l) => l.sort(cmp));
  const custom = sections.map((sec) => {
    const list = inSection.get(sec.id) || [];
    const byId = new Map(list.map((r) => [r.roomId, r]));
    return ["sec:" + sec.id, sec.name, orderedRooms(sec, new Set(byId.keys())).map((id) => byId.get(id)), sec];
  });
  const groups = [["invites", T("Invitations"), invites], ["unread", T("Unread"), unread], ["fav", T("Favourites"), fav], ...custom,
    ["chans", T("Rooms"), chans], ["dms", T("Direct messages"), dms], ["all", T("Conversations"), all]].filter((g) => g[2].length || g[3]);

  const nodes = [];
  for (const [key, title, arr, sec] of groups) {
    const isCol = !!collapsed[key];
    const sectionUnread = isCol ? arr.reduce((n, r) => n + infos.get(r).u.total, 0) : 0;
    const sk = key + "|" + title + "|" + isCol + "|" + sectionUnread;
    let h = sectionCache.get(sk);
    if (!h) {
      h = el("div", { class: "sb-section" + (isCol ? " collapsed" : "") + (sec ? " custom" : ""), role: "listitem" },
        el("button", { type: "button", class: "sb-sec-toggle", "aria-expanded": String(!isCol),
          onclick: () => { collapsed[key] = !collapsed[key]; localStorage.setItem("pticha.collapsed", JSON.stringify(collapsed)); renderRoomList(); } },
          el("span", { class: "chev", html: icon("chevron-down", 16) }), el("span", {}, title),
          sectionUnread ? el("span", { class: "badge", "aria-label": tp(sectionUnread, "{0} unread", "{0} unread") }, sectionUnread) : null),
        sec ? el("button", { class: "sb-menu", title: T("Section options"), "aria-label": T("Section options"), html: icon("kebab", 16),
          onclick: (e) => { e.stopPropagation(); menuAt(e.currentTarget, sectionMenuItems(sec)); } }) : null);
      if (sec) {
        h.addEventListener("contextmenu", (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, sectionMenuItems(sec)); });
        // dropping a room on the header: at the end of the section
        h.addEventListener("dragover", (e) => { if (dragRoomId) { e.preventDefault(); h.classList.add("drop"); } });
        h.addEventListener("dragleave", () => h.classList.remove("drop"));
        h.addEventListener("drop", (e) => { e.preventDefault(); h.classList.remove("drop"); if (dragRoomId) saveSections(placeRoom(userSections(), dragRoomId, sec.id)); });
      }
      sectionCache.set(sk, h);
    }
    nodes.push(h);
    if (!isCol) for (const r of arr) nodes.push(roomItem(r, infos.get(r)));
  }
  if (!rooms.length) nodes.push(el("div", { class: "sb-empty" }, space ? T("No conversation of this space yet.") : T("No conversations yet.")));
  if (space) nodes.unshift(el("div", { class: "space-head", role: "listitem" }, el("b", {}, roomName(space)),
    el("button", { class: "sb-menu", title: T("Space options"), "aria-label": T("Space options"), html: icon("kebab", 16), onclick: (e) => menuAt(e.currentTarget, spaceMenuItems(space)) })));
  reconcile($("#room-list"), nodes);
  // Total unread of every account (application badge, window title)
  const totalUnread = mergedRooms("all").reduce((n, { room }) => n + unreadInfo(room).total, 0);
  window.desktop?.setUnread(totalUnread);
  document.title = totalUnread ? `(${totalUnread}) pticha` : T("pticha");
  scheduleIndexSave();
}

// ======================================================================
//  Room list index (instant display at start-up)
// ======================================================================
// The list is only rendered once every account is loaded (local cache or first sync);
// meanwhile, the encrypted copy of the last rendering is shown as is.
const listGate = { open: false, booting: false, deadline: 0, pending: null };
// Static page texts (index.html), translated once at start-up, before any user content
(function translateStatic() {
  if (getLanguage() === "en") return;      // the page is written in English
  document.title = T(document.title);
  for (const n of document.querySelectorAll("[title], [placeholder], [aria-label]")) {
    for (const a of ["title", "placeholder", "aria-label"]) if (n.hasAttribute(a)) n.setAttribute(a, T(n.getAttribute(a)));
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const s = node.nodeValue.trim();
    if (s) { const tr = T(s); if (tr !== s) node.nodeValue = node.nodeValue.replace(s, tr); }
  }
})();
window.desktop?.setLanguage?.(getLanguage());
// Screen readers: a button without text (icon only) gets the label of its tooltip
function labelIconButtons(root) {
  for (const b of root.querySelectorAll?.("button[title]:not([aria-label])") || []) if (!b.textContent.trim()) b.setAttribute("aria-label", b.title);
}
labelIconButtons(document);
new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { labelIconButtons(n); if (n.matches?.("button[title]:not([aria-label])") && !n.textContent.trim()) n.setAttribute("aria-label", n.title); } })
  .observe(document.body, { childList: true, subtree: true });
function listGateOpen() {
  if (listGate.open) return true;
  const ready = !listGate.booting && accounts.length && accounts.every((a) => a.shown || a.syncState === "ERROR");
  if (!ready && !(listGate.deadline && Date.now() > listGate.deadline)) return false;
  listGate.open = true;
  $("#room-list").classList.remove("from-index");
  const p = listGate.pending;
  listGate.pending = null;
  if (p) queueMicrotask(() => openRoom(p.roomId, true, p.accId));
  return true;
}
// Click on a room of the index: opened as soon as the real list is ready
$("#room-list").addEventListener("click", (e) => {
  if (listGate.open) return;
  const item = e.target.closest(".sb-item[data-room]");
  if (!item) return;
  listGate.pending = { roomId: item.dataset.room, accId: item.dataset.acc };
  $("#room-list").querySelectorAll(".sb-item.active").forEach((n) => n.classList.remove("active"));
  item.classList.add("active");
});
async function showRoomIndex() {
  const raw = localStorage.getItem(INDEX_KEY);
  if (!raw) return false;
  try {
    const key = await sessionKey();
    if (!key) return false;
    return restoreIndex($("#room-list"), $("#acc-filter"), await openJson(key, JSON.parse(raw)));
  } catch (e) { console.warn("room index ignored", e); localStorage.removeItem(INDEX_KEY); return false; }
}
const avatarThumbs = new Map();
/** Thumbnail (72 px, whole image, transparent background) of a displayed avatar, for the index. */
async function avatarThumb(url) {
  if (avatarThumbs.has(url)) return avatarThumbs.get(url);
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 72;
  const r = Math.min(72 / img.naturalWidth, 72 / img.naturalHeight), w = img.naturalWidth * r, h = img.naturalHeight * r;
  c.getContext("2d").drawImage(img, (72 - w) / 2, (72 - h) / 2, w, h);
  const d = c.toDataURL("image/webp", 0.85);
  avatarThumbs.set(url, d);
  return d;
}
let indexTimer = null;
function scheduleIndexSave() {
  clearTimeout(indexTimer);
  indexTimer = setTimeout(saveRoomIndex, 3000);
}
async function saveRoomIndex() {
  clearTimeout(indexTimer);
  if (!listGate.open || !accounts.length) return;
  try {
    const key = await sessionKey();
    if (!key) return;                    // no system protection: nothing is written (like the media cache)
    const snap = await snapshotIndex($("#room-list"), $("#acc-filter"), avatarThumb);
    if (snap) localStorage.setItem(INDEX_KEY, JSON.stringify(await sealJson(key, snap)));
    else localStorage.removeItem(INDEX_KEY);
  } catch (e) { console.warn("room index", e); }
}

function roomItem(room, info) {
  info ||= { last: lastMessage(room), accs: [accOf(room)].filter(Boolean), name: roomName(room), dm: isDM(room), u: unreadInfo(room), invite: room.getMyMembership() === "invite" };
  const { u, invite, last, dm } = info;
  const mode = prefs.viewMode;
  const c = roomClient(room);
  const partner = dm ? dmPartner(room) : null;
  const muted = roomNotifLevel(room) === "mute";
  // Draft in progress in another room than the displayed one (room or thread)
  const draftKey = room.roomId === currentRoomId ? null : Object.keys(drafts).find((k) => k === room.roomId || k.startsWith(room.roomId + "|"));
  const draft = draftKey ? drafts[draftKey] : "";
  const preview = mode !== "extended" ? "" : invite ? T("You are invited") : draft ? T("Draft: ") + draft.replace(/\s+/g, " ").slice(0, 120) : last ? (last.getSender() === myId(room) ? T("You: ") : dm ? "" : T("{0}: ", last.sender?.name || last.getSender())) + eventPreviewText(last) : "";
  // Account colour stripe (several colours when the room is shared between accounts)
  const colors = multi() ? (info.accs || []).map((a) => a.rec.color) : [];
  const active = isCurrent(room) || (room.roomId === currentRoomId && (info.accs || []).some((a) => a.client === client));
  const sig = [mode, prefs.showAvatars, active, info.name, dm, partner && presenceOf(partner, c), partner && (room.getMember(partner)?.getMxcAvatarUrl() || profileCache.get(partner)?.avatar_url),
    room.getMxcAvatarUrl(), u.total, u.highlight, u.marked, u.variant, invite, muted, !!draft, preview, last && fmtShort(last.getTs()), isPublic(room), room.hasEncryptionStateEvent(), colors.join(), c.getUserId()].join("|");
  const cached = roomItemCache.get(room.roomId);
  if (cached && cached.sig === sig) return cached.node;

  const srLabel = [info.name, invite ? T("Invited") : null, u.total ? tp(u.total, "{0} unread", "{0} unread") : u.marked ? T("marked unread") : u.activity ? T("unread messages") : null,
    u.highlight ? tp(u.highlight, "{0} mention", "{0} mentions") : null, draft ? T("draft") : null, muted ? T("notifications off") : null].filter(Boolean).join(", ");
  const item = el("div", { class: `sb-item ${mode}` + (active ? " active" : "") + (u.any || invite ? " unread" : ""), role: "listitem", tabindex: "0",
    "aria-label": srLabel, "aria-current": active ? "true" : null,
    title: info.name + (colors.length ? " — " + (info.accs || []).map(accLabel).join(", ") : "") });
  if (colors.length) {
    item.append(el("span", { class: "acc-bar", style: { background: stripeGradient(colors) } }));
  }
  if (prefs.showAvatars) {
    const av = el("span", { class: "sb-av" }, roomAvatar(room, mode === "extended" ? 36 : mode === "medium" ? 28 : 20));
    if (dm) av.append(el("span", { class: "bullet " + presenceOf(partner, c) }));
    item.append(av);
  } else if (dm) item.append(el("span", { class: "bullet " + presenceOf(partner, c) }));
  const name = el("span", { class: "sb-name" }, info.name);
  const badge = invite ? el("span", { class: "badge warning" }, "!") :
    u.total ? el("span", { class: "badge " + u.variant, title: u.highlight ? `${u.highlight} mention(s)` : T("{0} unread message(s)", u.total) }, badgeLabel(u.total, u.highlight > 0)) :
    u.marked ? el("span", { class: "badge dot", title: T("Marked as unread") }) :
    u.activity ? el("span", { class: "badge dot", title: T("Unread messages (no notification)") }) : null;
  const mutedEl = muted ? el("span", { class: "sb-icon", title: T("Notifications off"), html: icon("bell", 14) }) : null;
  const draftEl = draft ? el("span", { class: "sb-icon sb-draft", title: T("Draft in progress"), "aria-label": T("Draft in progress"), html: icon("edit", 14) }) : null;
  const menuBtn = el("button", { class: "sb-menu", title: T("Options"), html: icon("kebab", 16), onclick: (e) => { e.stopPropagation(); menuAt(e.currentTarget, roomMenuItems(room)); } });
  if (mode === "extended") {
    item.append(el("div", { class: "sb-main" },
      el("div", { class: "sb-line" }, roomTypeIcon(room, 14), name, draftEl, mutedEl, last ? el("span", { class: "sb-time" }, fmtShort(last.getTs())) : null, menuBtn),
      el("div", { class: "sb-line" }, el("span", { class: "sb-last" }, preview), badge)));
  } else {
    item.append(...[roomTypeIcon(room), name, draftEl, mutedEl, badge, menuBtn].filter(Boolean));
  }
  const accId = accOf(room)?.rec.id;
  item.dataset.room = room.roomId;
  if (accId) item.dataset.acc = accId;
  item.addEventListener("click", () => openRoom(room.roomId, true, accId));
  item.addEventListener("keydown", (e) => {
    if (e.target !== item) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); item.click(); }
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); menuAt(item, roomMenuItems(room)); }
  });
  // Drag and drop: put the room in a section, or change its order in the section
  item.draggable = true;
  item.addEventListener("dragstart", (e) => { dragRoomId = room.roomId; e.dataTransfer.effectAllowed = "move"; item.classList.add("dragging"); });
  item.addEventListener("dragend", () => { dragRoomId = null; item.classList.remove("dragging"); });
  item.addEventListener("dragover", (e) => { if (dragRoomId && dragRoomId !== room.roomId && sectionOf(userSections(), room.roomId)) { e.preventDefault(); item.classList.add("drop"); } });
  item.addEventListener("dragleave", () => item.classList.remove("drop"));
  item.addEventListener("drop", (e) => {
    e.preventDefault(); item.classList.remove("drop");
    const sec = sectionOf(userSections(), room.roomId);
    if (dragRoomId && sec && dragRoomId !== room.roomId) saveSections(placeRoom(userSections(), dragRoomId, sec.id, room.roomId));
  });
  item.addEventListener("contextmenu", (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, roomMenuItems(room)); });
  roomItemCache.set(room.roomId, { sig, node: item });
  return item;
}

/** Notification level of a room (title and the three choices). */
function roomNotifItems(room) {
  const lvl = roomNotifLevel(room);
  return [
    { title: T("Notifications") },
    { label: T("All messages"), checked: lvl === "all", action: () => setRoomNotifLevel(room, "all") },
    { label: T("Mentions only"), checked: lvl === "mentions", action: () => setRoomNotifLevel(room, "mentions") },
    { label: T("Off"), checked: lvl === "mute", action: () => setRoomNotifLevel(room, "mute") },
  ];
}
function roomMenuItems(room) {
  const fav = !!room.tags["m.favourite"];
  const u = unreadInfo(room);
  const space = currentSpace();
  const inSpace = space && childrenOfSpace(space.roomId).includes(room.roomId) && space.currentState.maySendStateEvent("m.space.child", accOf(space)?.me);
  return [
    u.any ? { icon: "read-all", label: T("Mark as read"), action: () => markRead(room, true) } : { icon: "unread", label: T("Mark as unread"), action: () => markUnread(room) },
    { icon: "star", label: fav ? T("Remove from favourites") : T("Add to favourites"), action: () => toggleFav(room) },
    { icon: "list-bullets", label: T("Move to a section…"), action: () => chooseSectionModal(room) },
    ...(sectionOf(userSections(), room.roomId) ? [
      { label: T("Move up in the section"), action: () => saveSections(stepRoomInSection(userSections(), room.roomId, -1)) },
      { label: T("Move down in the section"), action: () => saveSections(stepRoomInSection(userSections(), room.roomId, 1)) },
      { label: T("Remove from the section"), action: () => saveSections(placeRoom(userSections(), room.roomId, null)) }] : []),
    "-",
    ...roomNotifItems(room),
    "-",
    inSpace ? { icon: "close", label: T("Remove from the space “{0}”", roomName(space)), action: () => removeFromSpace(space, room) } : null,
    { icon: "door", label: T("Leave"), danger: true, action: () => leaveRoom(room) },
  ];
}

// Custom sections (Matrix profile of the first account: they follow the user across devices)
let dragRoomId = null;
const sectionsClient = () => accounts[0]?.client;
const userSections = () => normalizeSections(sectionsClient()?.getAccountData(SECTIONS_EVENT)?.getContent());
async function saveSections(list) {
  try { await sectionsClient().setAccountData(SECTIONS_EVENT, { sections: list }); }
  catch (e) { toast(T("Could not save sections: ") + (e.data?.error || e.message), true); }
  scheduleRoomList();
}
async function newSectionPrompt() {
  const input = el("input", { maxlength: "60", placeholder: T("Projects, Clients…"), "aria-label": T("Section name") });
  const name = await modal(T("New section"), [el("label", {}, T("Name"), input)], [[T("Cancel"), "secondary", null], [T("Create"), "primary", () => input.value.trim() || KEEP]]);
  if (!name) return null;
  const list = addSection(userSections(), name);
  await saveSections(list);
  return list[list.length - 1];
}
async function chooseSectionModal(room) {
  const list = userSections();
  const cur = sectionOf(list, room.roomId);
  const sel = el("select", { "aria-label": T("Section") }, el("option", { value: "" }, T("— None (usual groups) —")),
    ...list.map((sc) => el("option", { value: sc.id, selected: cur?.id === sc.id }, sc.name)), el("option", { value: "__new" }, T("New section…")));
  const v = await modal(T("Move “{0}”", roomName(room)), [el("label", {}, T("Section"), sel)], [[T("Cancel"), "secondary", null], [T("Move"), "primary", () => sel.value || "__none"]]);
  if (!v) return;
  if (v === "__new") { const sc = await newSectionPrompt(); if (sc) await saveSections(placeRoom(userSections(), room.roomId, sc.id)); return; }
  await saveSections(placeRoom(userSections(), room.roomId, v === "__none" ? null : v));
}
function sectionMenuItems(sec) {
  return [
    { icon: "edit", label: T("Rename"), action: async () => {
      const input = el("input", { maxlength: "60", value: sec.name, "aria-label": T("Section name") });
      const name = await modal(T("Rename the section"), [el("label", {}, T("Name"), input)], [[T("Cancel"), "secondary", null], [T("Rename"), "primary", () => input.value.trim() || KEEP]]);
      if (name) saveSections(renameSection(userSections(), sec.id, name));
    } },
    { label: T("Move up"), action: () => saveSections(moveSection(userSections(), sec.id, -1)) },
    { label: T("Move down"), action: () => saveSections(moveSection(userSections(), sec.id, 1)) },
    "-",
    { icon: "trash", label: T("Delete the section"), danger: true, action: async () => {
      if (await confirmModal(T("Delete the section"), T("The rooms in “{0}” will return to the usual groups.", sec.name), T("Delete"), true)) saveSections(removeSection(userSections(), sec.id));
    } },
  ];
}

async function toggleFav(room) {
  try {
    if (room.tags["m.favourite"]) await roomClient(room).deleteRoomTag(room.roomId, "m.favourite");
    else await roomClient(room).setRoomTag(room.roomId, "m.favourite", { order: 0.5 });
  } catch (e) { toast(e.message, true); }
}
function lastReadableEvent(room) {
  const evs = room.getLiveTimeline().getEvents();
  for (let i = evs.length - 1; i >= 0; i--) if (!evs[i].getId()?.startsWith("~")) return evs[i];
  return null;
}
function markRead(room, includingThreads = false) {
  const last = lastReadableEvent(room);
  const c = roomClient(room);
  if (last) c.setRoomReadMarkers(room.roomId, last.getId(), last).catch(() => {});
  if (includingThreads) for (const t of room.getThreads()) { const r = t.replyToEvent; if (r && !r.getId()?.startsWith("~")) c.sendReadReceipt(r).catch(() => {}); }
  if (markedUnread(room)) c.setRoomAccountData(room.roomId, "m.marked_unread", { unread: false }).catch(() => {});
}
async function markUnread(room) {
  try { await roomClient(room).setRoomAccountData(room.roomId, "m.marked_unread", { unread: true }); }
  catch (e) { toast(e.message, true); }
  if (isCurrent(room)) goHome();
}
async function leaveRoom(room) {
  if (!(await confirmModal(T("Leave the room"), T("Do you really want to leave “{0}”?", roomName(room)), T("Leave"), true))) return;
  try { await roomClient(room).leave(room.roomId); if (isCurrent(room)) goHome(); }
  catch (e) { toast(e.data?.error || e.message, true); }
}

function renderMe() {
  if (!client) return;
  let a;
  if (multi()) {
    // Stacked avatars: one per account, ringed with the account colour
    a = el("span", { class: "me-stack" }, accounts.slice(0, 3).map((acc) => {
      const u = acc.client.getUser(acc.me);
      const av = avatarEl(acc.me, u?.displayName || acc.me, u?.avatarUrl, 28);
      av.style.boxShadow = `0 0 0 2px var(--bg-nav), 0 0 0 4px ${acc.rec.color}`;
      return av;
    }));
  } else {
    const u = client.getUser(me);
    a = avatarEl(me, u?.displayName || me, u?.avatarUrl, 28);
  }
  a.id = "me-avatar";
  $("#me-avatar").replaceWith(a);
  const p = localStorage.getItem("pticha.presence") || "online";
  $("#me-status").className = "bullet " + (p === "unavailable" ? "away" : p);
  const u = client.getUser(me);
  $("#home-user").textContent = u?.displayName || me;
  $("#home-server").textContent = multi()
    ? T("{0} accounts connected: {1}", accounts.length, accounts.map((x) => `${x.me} (${accLabel(x)})`).join(", "))
    : T("Connected to {0} as {1}", client.getDomain(), me);
}

// ======================================================================
//  Navigation
// ======================================================================
// Navigation history: "account|room" entries (null = home)
function pushHistory(roomId) {
  const entry = roomId ? (activeAcc?.rec.id || "") + "|" + roomId : null;
  if (navHistory.stack[navHistory.pos] === entry) return;
  navHistory.stack = navHistory.stack.slice(0, navHistory.pos + 1);
  navHistory.stack.push(entry);
  navHistory.pos = navHistory.stack.length - 1;
}
const goHistory = (entry) => { if (!entry) return goHome(false); const i = entry.indexOf("|"); openRoom(entry.slice(i + 1), false, entry.slice(0, i)); };
$("#nb-back").addEventListener("click", () => { if (navHistory.pos > 0) goHistory(navHistory.stack[--navHistory.pos]); });
$("#nb-fwd").addEventListener("click", () => { if (navHistory.pos < navHistory.stack.length - 1) goHistory(navHistory.stack[++navHistory.pos]); });

function goHome(push = true) {
  saveDrafts();
  currentRoomId = null;
  if (push) pushHistory(null);
  $("#room").classList.add("hidden");
  $("#home").classList.remove("hidden");
  $("#nb-home").classList.add("active");
  renderRoomList();
}
$("#nb-home").addEventListener("click", () => goHome());

// Navigation bar search
const nbInput = $("#nb-search-input");
let nbSel = 0, nbItems = [];
async function renderSearchResults() {
  const q = nbInput.value.trim().toLowerCase();
  const box = $("#nb-results");
  box.innerHTML = "";
  nbItems = [];
  // Rooms of every account (one copy per room)
  const rooms = mergedRooms("all").map((x) => x.room).filter((r) => !q || roomName(r).toLowerCase().includes(q) || (r.getCanonicalAlias() || "").toLowerCase().includes(q))
    .sort((a, b) => lastActivity(b) - lastActivity(a)).slice(0, q ? 10 : 8);
  if (rooms.length) box.append(el("div", { class: "grp" }, q ? T("Rooms and conversations") : T("Recent")));
  for (const r of rooms) {
    const a = accOf(r);
    nbItems.push([r.roomId, null, el("div", { class: "row" }, multi() ? el("span", { class: "acc-dot", style: { background: a?.rec.color } }) : null, roomAvatar(r, 20), roomTypeIcon(r, 14), el("span", {}, roomName(r)),
      unreadInfo(r).total ? el("span", { class: "badge " + unreadInfo(r).variant }, unreadInfo(r).total) : null), a?.rec.id]);
  }
  nbItems.forEach(([, , n]) => box.append(n));
  if (q.length >= 2) {
    try {
      const res = await client.searchUserDirectory({ term: q, limit: 6 });
      if (nbInput.value.trim().toLowerCase() !== q) return;
      const users = res.results.filter((u) => u.user_id !== me);
      if (users.length) box.append(el("div", { class: "grp" }, T("Users")));
      for (const u of users) {
        const n = el("div", { class: "row" }, avatarEl(u.user_id, u.display_name || u.user_id, u.avatar_url, 20), el("span", {}, u.display_name || u.user_id), el("small", {}, u.user_id));
        nbItems.push([null, u.user_id, n]);
        box.append(n);
      }
    } catch {}
  }
  if (!nbItems.length) box.append(el("div", { class: "grp" }, T("No results")));
  nbItems.forEach(([rid, uid, n], i) => {
    n.classList.toggle("sel", i === nbSel);
    n.addEventListener("mousedown", (e) => { e.preventDefault(); pickSearch(i); });
  });
  box.classList.remove("hidden");
}
function pickSearch(i) {
  const it = nbItems[i];
  if (!it) return;
  nbInput.value = "";
  nbInput.blur();
  $("#nb-results").classList.add("hidden");
  if (it[0]) openRoom(it[0], true, it[3]); else startDM([it[1]]);
}
nbInput.addEventListener("focus", () => { nbSel = 0; renderSearchResults(); });
nbInput.addEventListener("blur", () => setTimeout(() => $("#nb-results").classList.add("hidden"), 120));
let nbTimer;
nbInput.addEventListener("input", () => { nbSel = 0; clearTimeout(nbTimer); nbTimer = setTimeout(renderSearchResults, 120); });
nbInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    nbSel = (nbSel + (e.key === "ArrowDown" ? 1 : nbItems.length - 1)) % Math.max(1, nbItems.length);
    nbItems.forEach(([, , n], i) => n.classList.toggle("sel", i === nbSel));
  } else if (e.key === "Enter") { e.preventDefault(); pickSearch(nbSel); }
  else if (e.key === "Escape") { nbInput.value = ""; nbInput.blur(); }
});
// Keyboard shortcuts (list shown with Ctrl+/ or F1)
const SHORTCUTS = [
  [`${MOD}+K`, T("Go to a room or a person")],
  [`${MOD}+F`, T("Search the room's messages")],
  [`${MOD}+${T("Shift")}+F`, T("Search all rooms")],
  [T("Alt+↑ / Alt+↓"), T("Previous / next room")],
  [T("Alt+Shift+↑ / Alt+Shift+↓"), T("Previous / next unread room")],
  [T("Ctrl+Alt+↑ / Ctrl+Alt+↓"), T("Previous / next space")],
  [T("Esc"), T("Mark the room as read (empty composer)")],
  [T("Shift+Esc"), T("Mark all as read")],
  ["↑", T("Edit my last message (empty composer)")],
  [`${MOD}+B / ${MOD}+I`, T("Bold / italic")],
  [T("Shift+Enter"), T("New line")],
  [`${MOD}+,`, T("Preferences")],
  [`${MOD}+= / ${MOD}+- / ${MOD}+0`, T("Zoom in / zoom out / normal size")],
  [T("{0}+/ or F1", MOD), T("List of shortcuts")],
];
/** Keys of a shortcut ("Ctrl+Shift+F / F1") as <kbd> elements. */
function keysNodes(spec) {
  const out = [];
  spec.split(" / ").forEach((alt, i) => {
    if (i) out.push(" / ");
    alt.split(" ou ").forEach((part, k) => {
      if (k) out.push(T(" or "));
      part.split(/(?<=\S)\+(?=\S)/).forEach((key, j) => { if (j) out.push("+"); out.push(el("kbd", {}, key)); });
    });
  });
  return out;
}
function shortcutsModal() {
  modal(T("Keyboard shortcuts"), [el("table", { class: "shortcuts" }, ...SHORTCUTS.map(([k, d]) => el("tr", {}, el("td", {}, ...keysNodes(k)), el("td", {}, d))))],
    [[T("Close"), "primary", null]]);
}
/** Next / previous room in the displayed list (optionally unread ones only). */
function stepRoom(dir, unreadOnly = false) {
  const items = $$("#room-list .sb-item[data-room]");
  if (!items.length) return;
  const i = items.findIndex((n) => n.classList.contains("active"));
  for (let k = 1; k <= items.length; k++) {
    const j = i < 0 ? (dir > 0 ? k - 1 : items.length - k) : i + dir * k;
    if (j < 0 || j >= items.length) return;
    if (!unreadOnly || items[j].classList.contains("unread")) return items[j].click();
  }
}
function markAllRead() {
  let n = 0;
  for (const { room } of mergedRooms("all")) if (unreadInfo(room).any) { markRead(room, true); n++; }
  toast(n ? tp(n, "{0} conversation marked as read", "{0} conversations marked as read") : T("Everything is already read"), "ok");
}
const typing = (e) => e.target.closest?.("input, textarea, select, [contenteditable]");
document.addEventListener("keydown", (e) => {
  if (isMod(e) && e.key.toLowerCase() === "k") { e.preventDefault(); nbInput.focus(); nbInput.select(); return; }
  if (isMod(e) && e.key.toLowerCase() === "f" && client) { e.preventDefault(); showSearch(e.shiftKey || !currentRoomId ? "all" : "room"); return; }
  if ((isMod(e) && e.key === "/") || e.key === "F1") { e.preventDefault(); shortcutsModal(); return; }
  if (isMod(e) && e.key === ",") { e.preventDefault(); prefsModal(); return; }
  if (isMod(e) && (e.key === "=" || e.key === "+")) { e.preventDefault(); setScale(1); return; }
  if (isMod(e) && e.key === "-") { e.preventDefault(); setScale(-1); return; }
  if (isMod(e) && e.key === "0") { e.preventDefault(); setScale(0); return; }
  if (e.key === "Escape" && e.shiftKey && client) { e.preventDefault(); markAllRead(); return; }
  if (e.key === "Escape") { $("#lightbox").classList.add("hidden"); closePickers(); hideMenu(); }
  if (e.altKey && e.ctrlKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && client) {
    e.preventDefault();
    stepSpace(e.key === "ArrowDown" ? 1 : -1);
  } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && client) {
    e.preventDefault();
    stepRoom(e.key === "ArrowDown" ? 1 : -1, e.shiftKey);
  }
  if (e.key === "?" && !typing(e) && !isMod(e)) { e.preventDefault(); shortcutsModal(); }
});

// Display menu
$("#nb-display").addEventListener("click", (e) => {
  const set = (k, v) => () => { prefs[k] = v; savePrefs(); renderRoomList(); };
  menuAt(e.currentTarget, [
    { title: T("Display") },
    { label: T("Extended"), checked: prefs.viewMode === "extended", action: set("viewMode", "extended") },
    { label: T("Medium"), checked: prefs.viewMode === "medium", action: set("viewMode", "medium") },
    { label: T("Condensed"), checked: prefs.viewMode === "condensed", action: set("viewMode", "condensed") },
    { label: T("Avatars"), checked: prefs.showAvatars, action: set("showAvatars", !prefs.showAvatars) },
    joinedSpaces().size ? { label: T("Spaces bar"), checked: prefs.spacesBar, action: () => setSpacesBar(!prefs.spacesBar) } : null,
    "-",
    { title: T("Sort by") },
    { label: T("Activity"), checked: prefs.sort === "activity", action: set("sort", "activity") },
    { label: T("Name"), checked: prefs.sort === "alpha", action: set("sort", "alpha") },
    "-",
    { title: T("Group by") },
    { label: T("Unread"), checked: prefs.groupUnread, action: set("groupUnread", !prefs.groupUnread) },
    { label: T("Favourites"), checked: prefs.groupFav, action: set("groupFav", !prefs.groupFav) },
    { label: T("Conversation types"), checked: prefs.groupType, action: set("groupType", !prefs.groupType) },
  ]);
});
$("#nb-create").addEventListener("click", (e) => menuAt(e.currentTarget, [
  { icon: "at", label: T("Direct message"), action: newDMModal },
  { icon: "hash", label: T("Room"), action: createRoomModal },
  { icon: "directory", label: T("Space"), action: createSpaceModal },
  { icon: "list-bullets", label: T("List section"), action: newSectionPrompt },
  "-",
  { icon: "door", label: T("Join a room"), action: joinModal },
]));
$("#nb-directory").addEventListener("click", directoryModal);
$("#nb-prefs").addEventListener("click", prefsModal);
$("#nb-me").addEventListener("click", (e) => {
  const p = localStorage.getItem("pticha.presence") || "online";
  const accountItems = multi()
    ? [{ title: T("Accounts") },
       ...accounts.map((a) => {
         const u = a.client.getUser(a.me);
         const av = avatarEl(a.me, u?.displayName || a.me, u?.avatarUrl, 24);
         av.style.boxShadow = `0 0 0 2px ${a.rec.color}`;
         return { prefix: av, label: `${accLabel(a)} — ${a.me}`, action: () => accountModal(a) };
       })]
    : (() => {
        const u = client.getUser(me);
        return [{ node: el("div", { class: "menu-head" }, avatarEl(me, u?.displayName, u?.avatarUrl, 36), el("div", {}, el("b", {}, u?.displayName || me), el("small", {}, me))) },
          { icon: "user", label: T("My account"), action: profileModal },
          sessionInfo().oauthClientId ? { icon: "settings", label: T("Manage my account (identity)"), action: openAccountManagement } : null,
          { icon: "shield", label: T("Security and encryption"), action: securityModal }];
      })();
  menuAt(e.currentTarget, [
    ...accountItems,
    { icon: "plus", label: T("Add an account"), action: () => showLogin({ adding: true }) },
    "-",
    { title: multi() ? T("Status (all accounts)") : T("Status") },
    { prefix: el("span", { class: "bullet online" }), label: T("Online"), checked: p === "online", action: () => userSetPresence("online") },
    { prefix: el("span", { class: "bullet away" }), label: T("Away"), checked: p === "unavailable", action: () => userSetPresence("unavailable") },
    { prefix: el("span", { class: "bullet busy" }), label: T("Busy"), checked: p === "busy", action: () => userSetPresence("busy") },
    { prefix: el("span", { class: "bullet offline" }), label: T("Offline"), checked: p === "offline", action: () => userSetPresence("offline") },
    { icon: "edit", label: localStorage.getItem("pticha.statusMsg") ? T("Status: “{0}”", localStorage.getItem("pticha.statusMsg")) : T("Set a status…"), action: statusModal },
    "-",
    { icon: "clock", label: T("Scheduled messages and reminders") + (scheduled.length ? ` (${scheduled.length})` : ""), action: scheduledModal },
    { icon: "bookmark", label: T("Saved messages") + (savedCount() ? ` (${savedCount()})` : ""), action: savedModal },
    { icon: "settings", label: T("Preferences"), action: prefsModal },
    accounts.some(adminPossible) ? { icon: "shield-check", label: T("Administration"), action: openAdministration } : null,
    prefs.debug ? { icon: "bug", label: T("Debug log"), action: debugLogModal } : null,
    { icon: "home", label: T("Welcome guide"), action: () => welcomeWizard(activeAcc) },
    { icon: "star", label: T("What's new"), action: () => whatsNewModal(notesSince("0.0.0", appVersion).slice(0, 3)) },
    { icon: "info", label: T("About") + (appVersion ? ` — version ${appVersion}` : ""), action: aboutModal },
    { icon: "eye", label: document.documentElement.dataset.theme === "dark" ? T("Switch to light theme") : T("Switch to dark theme"), action: () => applyTheme({ ...getTheme(), mode: document.documentElement.dataset.theme === "dark" ? "light" : "dark" }) },
    ...(multi() ? [] : ["-", { icon: "logout", label: T("Sign out"), danger: true, action: logout }]),
  ], { alignRight: true });
});

/** Account sheet: name and colour in pticha, profile, security, sign-out. */
async function accountModal(acc) {
  const u = acc.client.getUser(acc.me);
  const label = el("input", { value: acc.rec.label, placeholder: acc.client.getDomain() });
  let color = acc.rec.color;
  const swatches = el("div", { class: "swatches" });
  const custom = el("input", { type: "color", value: color, title: T("Other colour") });
  const renderSw = () => swatches.replaceChildren(...ACCOUNT_COLORS.map((c) => el("button", { type: "button", class: "swatch" + (c === color ? " on" : ""), style: { background: c }, title: c, onclick: () => { color = c; custom.value = c; renderSw(); } })), custom);
  custom.addEventListener("input", () => { color = custom.value; renderSw(); });
  renderSw();
  const act = (fn) => () => { closeTopModal(); useAccount(acc); fn(); };
  const ok = await modal(T("Account"), [
    el("div", { class: "info-center" }, avatarEl(acc.me, u?.displayName || acc.me, u?.avatarUrl, 120), el("h3", {}, u?.displayName || acc.me), el("div", { class: "sub" }, acc.me)),
    el("label", {}, T("Account name in pticha"), label, el("div", { class: "hint" }, T("Shown on filters and colour markers (default: the server name)."))),
    el("label", {}, T("Colour"), swatches),
    el("div", { class: "cb-actions" },
      el("button", { class: "btn secondary", onclick: act(profileModal) }, T("Profile")),
      el("button", { class: "btn secondary", onclick: act(securityModal) }, T("Security")),
      acc.session?.oauthClientId ? el("button", { class: "btn secondary", onclick: act(openAccountManagement) }, T("Manage identity")) : null,
      el("button", { class: "btn secondary-danger", onclick: () => { closeTopModal(); logoutAccount(acc); } }, T("Sign out"))),
  ], [[T("Cancel"), "secondary", false], [T("Save"), "primary", true]]);
  if (!ok) return;
  acc.rec.label = label.value.trim().slice(0, 40);
  acc.rec.color = /^#[0-9a-f]{6}$/i.test(color) ? color : acc.rec.color;
  saveRecords();
  roomItemCache.clear();
  renderMe(); renderSyncState(); renderAccountFilter(); renderRoomList();
  if (currentRoomId) { renderRoomHeader(); mainComposer && (mainComposer.membership = null); mountMainComposer(client.getRoom(currentRoomId)); }
}
document.querySelector(".home-cards").addEventListener("click", (e) => {
  const a = e.target.closest("[data-act]")?.dataset.act;
  if (a === "create") createRoomModal();
  if (a === "directory") directoryModal();
  if (a === "dm") newDMModal();
  if (a === "crypto") securityModal();
});

async function setPresenceFor(acc, p) {
  const presence = { online: "online", unavailable: "unavailable", busy: "unavailable", offline: "offline" }[p];
  const msg = presenceMessage(p, localStorage.getItem("pticha.statusMsg"));
  const ticket = (acc.presenceTicket = (acc.presenceTicket || 0) + 1);
  for (let attempt = 0; attempt < 3; attempt++) {
    try { await acc.client.setPresence({ presence, status_msg: msg }); return; }
    catch (e) {
      // The server limits status changes (Synapse: ~1 every 10 s): retry after the given delay,
      // unless a more recent change was requested in the meantime
      if (e?.httpStatus !== 429) return;
      await new Promise((r) => setTimeout(r, Math.min(Math.max(e.data?.retry_after_ms ?? 2000, 500), 30000)));
      if (ticket !== acc.presenceTicket) return;
    }
  }
}
// ======================================================================
//  Scheduled messages and reminders
// ======================================================================
// Stored encrypted (AES-GCM, key protected by the operating system): they contain message text.
// Without system protection, they stay in memory and are lost on exit (the user is warned).
let scheduled = [];
const scheduledLoaded = (async () => {
  try {
    const raw = localStorage.getItem("pticha.scheduled");
    const key = raw && await sessionKey();
    if (raw && key) scheduled = await openJson(key, JSON.parse(raw));
  } catch (e) { console.warn("unreadable scheduled messages", e); }
})();
async function persistScheduled() {
  const key = await sessionKey();
  if (!key || !scheduled.length) return localStorage.removeItem("pticha.scheduled");
  localStorage.setItem("pticha.scheduled", JSON.stringify(await sealJson(key, scheduled)));
}
async function addScheduled(item) {
  await scheduledLoaded;
  scheduled.push({ id: crypto.randomUUID(), created: Date.now(), ...item });
  scheduled.sort((a, b) => a.at - b.at);
  await persistScheduled();
  if (!(await sessionKey())) toast(T("Without system protection, this item will be lost when pticha closes."), true);
}
async function removeScheduled(id) { scheduled = scheduled.filter((x) => x.id !== id); await persistScheduled(); }
const accById = (id) => accounts.find((a) => a.rec.id === id) || accounts[0];
async function sendScheduled(it) {
  const acc = accById(it.accId);
  if (!acc?.client?.getRoom(it.roomId)) return toast(T("Scheduled message: room not found for this account."), true);
  // (thread: null and not undefined, otherwise the SDK takes the content for a thread ID)
  try { await acc.client.sendMessage(it.roomId, it.threadId ?? null, it.content); await removeScheduled(it.id); }
  catch (e) { toast(T("Could not send the scheduled message: ") + (e.data?.error || e.message), true); }
}
/** Reminder due: notification and message in pticha. */
function fireReminder(it) {
  const acc = accById(it.accId);
  const room = acc?.client?.getRoom(it.roomId);
  const title = T("Reminder") + (room ? " · " + roomName(room) : "");
  const open = () => { window.desktop?.focus(); jumpToEvent(it.roomId, it.eventId, acc?.rec.id, it.threadRootId); };
  try { const n = new Notification(title, { body: it.preview || "", silent: false }); n.onclick = open; } catch {}
  toast(`${title} : ${(it.preview || "").slice(0, 80)}`);
  removeScheduled(it.id);
}
const latePrompted = new Set();
async function scheduledTick() {
  await scheduledLoaded;
  if (!accounts.some((a) => a.caughtUp)) return;          // wait until accounts are connected
  const { due, late } = dueItems(scheduled);
  for (const it of due) it.kind === "message" ? await sendScheduled(it) : fireReminder(it);
  for (const it of late) {
    if (latePrompted.has(it.id)) continue;
    latePrompted.add(it.id);
    const room = accById(it.accId)?.client?.getRoom(it.roomId);
    modal(T("Scheduled message not sent"), [el("p", {}, T("This message was scheduled for {0}{1}, but pticha was closed.", whenLabel(it.at), room ? T(" in “{0}”", roomName(room)) : "")),
      el("blockquote", { class: "sched-preview" }, it.content.body.slice(0, 300))], [
      [T("Delete"), "secondary-danger", () => removeScheduled(it.id)],
      [T("Edit"), "secondary", () => editScheduled(it)],
      [T("Send now"), "primary", () => sendScheduled(it)],
    ]);
  }
}
setInterval(scheduledTick, 15000);
/** Puts the text of a scheduled message back into its room's composer. */
async function editScheduled(it) {
  await removeScheduled(it.id);
  await openRoom(it.roomId, true, it.accId);
  if (mainComposer) { mainComposer.ta.value = it.content.body; mainComposer.autoGrow(); mainComposer.updateSend(); mainComposer.focus(); }
}
function pickDateTime(title) {
  const d = new Date(Date.now() + 3600e3);
  const pad = (n) => String(n).padStart(2, "0");
  const input = el("input", { type: "datetime-local", "aria-label": T("Date and time"),
    value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` });
  return modal(title, [el("label", {}, T("Date and time"), input)], [[T("Cancel"), "secondary", null], [T("OK"), "primary", () => {
    const at = parseLocalDateTime(input.value);
    if (!at) { toast(T("Choose a future date."), true); return KEEP; }
    return at;
  }]]);
}
function reminderMenu(anchor, ev) {
  const room = client.getRoom(ev.getRoomId());
  const add = (at) => at && addScheduled({ kind: "reminder", accId: accOf(room)?.rec.id, roomId: ev.getRoomId(), eventId: ev.getId(),
    threadRootId: ev.threadRootId || null, at, preview: `${ev.sender?.name || ev.getSender()} : ${eventPreviewText(ev)}`.slice(0, 200) })
    .then(() => toast(T("Reminder set for {0}", whenLabel(at)), "ok"));
  menuAt(anchor, [{ title: T("Remind me") }, ...reminderPresets().map((p) => ({ icon: "clock", label: p.label, action: () => add(p.at) })),
    { icon: "edit", label: T("Date and time…"), action: () => pickDateTime(T("Remind me")).then(add) }], { alignRight: true });
}
/** List of scheduled messages and reminders. */
async function scheduledModal() {
  await scheduledLoaded;
  const body = el("div", { class: "sched-list" });
  const render = () => {
    if (!scheduled.length) return body.replaceChildren(el("p", { class: "empty" }, T("No scheduled messages or reminders.")));
    body.replaceChildren(...scheduled.map((it) => {
      const room = accById(it.accId)?.client?.getRoom(it.roomId);
      const text = it.kind === "message" ? it.content.body : it.preview;
      return el("div", { class: "sched-item" },
        el("div", { class: "sched-head" }, el("span", { class: "sched-kind" }, it.kind === "message" ? T("Message") : T("Reminder")),
          el("b", {}, whenLabel(it.at)), room ? el("span", { class: "muted" }, " · " + roomName(room)) : null),
        el("div", { class: "sched-text" }, (text || "").slice(0, 200)),
        el("div", { class: "sched-actions" },
          it.kind === "message" ? el("button", { class: "btn secondary", onclick: async () => { await sendScheduled(it); render(); } }, T("Send now")) : null,
          it.kind === "message" ? el("button", { class: "btn secondary", onclick: () => { closeTopModal(); editScheduled(it); } }, T("Edit")) : null,
          el("button", { class: "btn secondary-danger", onclick: async () => { await removeScheduled(it.id); render(); } }, T("Delete"))));
    }));
  };
  render();
  modal(T("Scheduled messages and reminders"), body, [[T("Close"), "primary", null]], { wide: true });
}

/** Manual choice of the user: during quiet hours, it wins until they end. */
function userSetPresence(p) {
  localStorage.removeItem("pticha.autoBusy");
  if (quietHoursActive(prefs.quietHours)) localStorage.setItem("pticha.quietOverride", "1");
  return setPresence(p);
}
/** Custom status: presence, text (100 characters) and duration. */
function statusModal() {
  const cur = localStorage.getItem("pticha.presence") || "online";
  const pres = el("select", { "aria-label": T("Presence") }, ...[["online", T("Online")], ["unavailable", T("Away")], ["busy", T("Busy")], ["offline", T("Offline")]]
    .map(([v, l]) => el("option", { value: v, selected: v === cur }, l)));
  const text = el("input", { maxlength: "100", placeholder: T("In a meeting, travelling…"), value: localStorage.getItem("pticha.statusMsg") || "" });
  const dur = el("select", { "aria-label": T("Clear status after") }, ...STATUS_DURATIONS.map(([v, l]) => el("option", { value: v }, l)));
  const until = +localStorage.getItem("pticha.statusUntil");
  const info = until ? el("small", { class: "muted" }, T("Clears on: ") + new Date(until).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })) : null;
  modal(T("Set a status"), [el("label", {}, T("Presence"), pres), el("label", {}, T("Message"), text), el("label", {}, T("Clear after"), dur), info], [
    [T("Clear status"), "secondary", () => { localStorage.removeItem("pticha.statusMsg"); localStorage.removeItem("pticha.statusUntil"); return userSetPresence("online"); }],
    [T("Save"), "primary", () => {
      const msg = text.value.trim().slice(0, 100);
      if (msg) localStorage.setItem("pticha.statusMsg", msg); else localStorage.removeItem("pticha.statusMsg");
      const exp = statusExpiry(dur.value);
      if (exp) localStorage.setItem("pticha.statusUntil", String(exp)); else localStorage.removeItem("pticha.statusUntil");
      return userSetPresence(pres.value);
    }],
  ]);
}
/** Every 30 s: custom status expiry, start and end of quiet hours. */
function statusTick() {
  const until = +localStorage.getItem("pticha.statusUntil");
  if (until && Date.now() >= until) {
    localStorage.removeItem("pticha.statusUntil");
    localStorage.removeItem("pticha.statusMsg");
    localStorage.removeItem("pticha.autoBusy");
    setPresence("online");
    if (accounts.length) toast(T("Your custom status has expired: you are “Online” again."));
  }
  const active = quietHoursActive(prefs.quietHours), cur = localStorage.getItem("pticha.presence") || "online";
  if (!active) localStorage.removeItem("pticha.quietOverride");
  if (active && !localStorage.getItem("pticha.autoBusy") && !localStorage.getItem("pticha.quietOverride") && cur !== "busy" && cur !== "offline") {
    localStorage.setItem("pticha.presenceBeforeQuiet", cur);
    localStorage.setItem("pticha.autoBusy", "1");
    setPresence("busy");
  } else if (!active && localStorage.getItem("pticha.autoBusy")) {
    localStorage.removeItem("pticha.autoBusy");
    if (cur === "busy") setPresence(localStorage.getItem("pticha.presenceBeforeQuiet") || "online");
  }
}
setInterval(statusTick, 30000);
statusTick();
/** The status (online, away…) applies to every account. */
async function setPresence(p, save = true) {
  if (save) localStorage.setItem("pticha.presence", p);
  await Promise.all(accounts.map((a) => setPresenceFor(a, p)));
  renderMe();
}

// ======================================================================
//  Room
// ======================================================================
let firstUnreadId = null;
/** Opens a room; accId gives the account (room shared by several accounts). */
async function openRoom(roomId, push = true, accId = null, { keepSearch = false } = {}) {
  const has = (a) => ["join", "invite"].includes(a?.client?.getRoom(roomId)?.getMyMembership());
  const acc = accounts.find((a) => a.rec.id === accId && has(a)) || (has(activeAcc) && !accId ? activeAcc : null) || dedupeOwner(roomId) || accounts.find(has);
  if (!acc) return;
  const accChanged = acc !== activeAcc;
  useAccount(acc);
  const room = client.getRoom(roomId);
  if (!room) return;
  // Remembers the account used for this room (shared room: chosen identity)
  const pref = JSON.parse(localStorage.getItem("pticha.roomAccount") || "{}");
  if (pref[roomId] !== acc.rec.id) { pref[roomId] = acc.rec.id; localStorage.setItem("pticha.roomAccount", JSON.stringify(pref)); }
  const changed = currentRoomId !== roomId || accChanged;
  // a jump from the search keeps its panel open (results and query) in the room reached
  if (changed) { saveDrafts(); nodeCache.clear(); decoCache.clear(); clearFound(); if (!(keepSearch && ctxView?.kind === "search")) closeContext(); }
  currentRoomId = roomId;
  if (push) pushHistory(roomId);
  $("#nb-home").classList.remove("active");
  $("#home").classList.add("hidden");
  $("#room").classList.remove("hidden");
  if (changed || !mainComposer) firstUnreadId = computeFirstUnread(room);
  renderRoomHeader();
  renderRoomList();
  mountMainComposer(room);
  renderTimeline(true);
  if (room.getMyMembership() !== "join") return;
  if (markedUnread(room)) client.setRoomAccountData(roomId, "m.marked_unread", { unread: false }).catch(() => {});
  const tl = $("#timeline");
  for (let i = 0; i < 3 && tl.scrollHeight <= tl.clientHeight + 50 && room.getLiveTimeline().getPaginationToken(sdk.EventTimeline.BACKWARDS); i++) await loadMore(room);
  if (document.hasFocus()) markRead(room);
}

function computeFirstUnread(room) {
  const fr = room.getAccountData("m.fully_read")?.getContent()?.event_id || room.getEventReadUpTo(me);
  if (!fr) return null;
  const evs = room.getLiveTimeline().getEvents();
  const idx = evs.findIndex((e) => e.getId() === fr);
  if (idx < 0) return null;
  for (let i = idx + 1; i < evs.length; i++) if (evs[i].getSender() !== me && isMessageEvent(evs[i])) return evs[i].getId();
  return null;
}

function renderRoomHeader() {
  const room = client.getRoom(currentRoomId);
  if (!room) return;
  const accTag = $("#rh-acc");
  if (multi() && activeAcc) {
    accTag.textContent = accLabel(activeAcc);
    accTag.title = activeAcc.me;
    accTag.style.background = activeAcc.rec.color;
    accTag.classList.remove("hidden");
  } else accTag.classList.add("hidden");
  const a = roomAvatar(room, 36);
  a.id = "rh-avatar";
  $("#rh-avatar").replaceWith(a);
  $("#rh-name").textContent = roomName(room);
  const ic = roomTypeIcon(room, 18);
  $("#rh-icon").innerHTML = ic ? ic.innerHTML : "";
  let sub = room.currentState.getStateEvents("m.room.topic", "")?.getContent().topic || "";
  if (isDM(room)) {
    const uid = dmPartner(room);
    const p = presenceOf(uid);
    const statusMsg = client.getUser(uid)?.presenceStatusMsg;
    sub = [PRESENCE_LABEL[p], statusMsg, uid].filter(Boolean).join(" · ");
    $("#rh-icon").innerHTML = `<span class="bullet ${p}"></span>`;
  }
  $("#rh-topic").textContent = sub;
  const star = $("#rh-star");
  star.classList.toggle("on", !!room.tags["m.favourite"]);
  star.title = room.tags["m.favourite"] ? T("Remove from favourites") : T("Add to favourites");
  $("#rh-e2e").classList.toggle("hidden", !room.hasEncryptionStateEvent());
  renderKnockBanner(room);
}
/** Requests to join (room "ask to join"): banner for those who can invite; accept = invite, decline = remove. */
function renderKnockBanner(room) {
  const banner = $("#knock-banner");
  const knocks = room.getMembersWithMembership("knock");
  if (!knocks.length || !room.canInvite(me)) return banner.classList.add("hidden");
  banner.replaceChildren(el("span", {}, tp(knocks.length, "{0} request to join", "{0} requests to join")),
    el("button", { class: "btn small primary", onclick: () => knockRequestsModal(room) }, T("Review")));
  banner.classList.remove("hidden");
}
function knockRequestsModal(room) {
  const list = el("div", { class: "knock-list" });
  const render = () => {
    const knocks = room.getMembersWithMembership("knock");
    if (!knocks.length) return list.replaceChildren(el("div", { class: "empty" }, T("No pending request.")));
    list.replaceChildren(...knocks.map((m) => {
      const reason = m.events.member?.getContent()?.reason;
      const act = (fn, okText) => async (e) => {
        e.currentTarget.disabled = true;
        try { await fn(); toast(okText, "ok"); } catch (err) { toast(err.data?.error || err.message, true); }
        setTimeout(render, 300);
      };
      return el("div", { class: "dir-row" }, userAvatar(m.userId, 36, room),
        el("div", { class: "mn" }, el("div", {}, m.name || m.userId), el("div", {}, reason ? `${m.userId} · “${reason}”` : m.userId)),
        el("button", { class: "btn small secondary", onclick: act(() => roomClient(room).kick(room.roomId, m.userId, ""), T("Request declined")) }, T("Decline")),
        el("button", { class: "btn small primary", onclick: act(() => roomClient(room).invite(room.roomId, m.userId), T("Request accepted: {0} is invited", m.name || m.userId)) }, T("Accept")));
    }));
  };
  render();
  modal(T("Requests to join"), [list], [[T("Close"), "primary", null]], { wide: true });
}
/** Asks to join a room whose access is "ask to join" (optional message to the moderators). */
async function askToJoin(roomId, via = []) {
  const reason = el("input", { maxlength: "200", placeholder: T("Optional message for the moderators"), "aria-label": T("Message") });
  const ok = await modal(T("Ask to join"), [el("p", {}, T("The moderators of the room will accept or decline your request.")), el("label", {}, T("Message"), reason)],
    [[T("Cancel"), "secondary", null], [T("Send the request"), "primary", true]]);
  if (!ok) return;
  try {
    await client.knockRoom(roomId, { reason: reason.value.trim() || undefined, viaServers: via.length ? via : undefined });
    toast(T("Request sent: you will be invited once it is accepted."), "ok");
  } catch (e) { toast(e.data?.error || e.message, true); }
}
$("#rh-star").addEventListener("click", () => toggleFav(client.getRoom(currentRoomId)));

// ---------- event rendering ----------
const HIDDEN_TYPES = new Set([...POLL_RESPONSE, ...POLL_END, "m.reaction", "m.room.redaction", "m.room.power_levels", "m.room.join_rules", "m.room.history_visibility", "m.room.guest_access", "m.room.server_acl", "m.room.related_groups", "m.space.parent", "m.space.child", "im.vector.modular.widgets", "m.room.third_party_invite", "m.room.canonical_alias", "m.call.candidates"]);
function isDisplayable(ev) {
  const t = ev.getType();
  if (HIDDEN_TYPES.has(t) || ev.isRelation("m.replace")) return false;
  if (isMessageEvent(ev)) return true;
  if (t === "m.room.member") return prefs.showJoinLeave && !!systemText(ev);
  return ["m.room.name", "m.room.topic", "m.room.avatar", "m.room.encryption", "m.room.create", "m.room.pinned_events", "m.room.tombstone"].includes(t);
}

function systemText(ev) {
  const c = ev.getContent(), p = ev.getPrevContent() || {};
  switch (ev.getType()) {
    case "m.room.member": {
      const target = c.displayname || p.displayname || ev.getStateKey();
      if (c.membership === "join") {
        if (p.membership === "join") {
          if (p.displayname !== c.displayname) return [p.displayname || ev.getStateKey(), T(" changed their name to {0}", c.displayname || ev.getStateKey())];
          return null;
        }
        return [target, T(" joined the room")];
      }
      if (c.membership === "leave") {
        if (p.membership === "invite") return ev.getSender() === ev.getStateKey() ? [target, T(" declined the invitation")] : [target, T(" : invitation withdrawn")];
        return ev.getSender() === ev.getStateKey() ? [target, T(" left the room")] : [target, T(" was removed by {0}", ev.sender?.name || ev.getSender())];
      }
      if (c.membership === "invite") return [ev.sender?.name || ev.getSender(), T(" invited {0}", target)];
      if (c.membership === "ban") return [target, T(" was banned by {0}", ev.sender?.name || ev.getSender())];
      return null;
    }
    case "m.room.name": return [ev.sender?.name, T(" renamed the room to “{0}”", c.name)];
    case "m.room.topic": return [ev.sender?.name, T(" changed the room topic: {0}", c.topic || T("(empty)"))];
    case "m.room.avatar": return [ev.sender?.name, T(" changed the room avatar")];
    case "m.room.encryption": return [ev.sender?.name, T(" enabled end-to-end encryption")];
    case "m.room.create": return [ev.sender?.name || ev.getSender(), T(" created the room")];
    case "m.room.pinned_events": return [ev.sender?.name, T(" changed the pinned messages")];
    case "m.room.tombstone": return ["", T("This room has been replaced by a new room")];
  }
  return null;
}

function stripPlainReplyFallback(body) {
  const lines = body.split("\n");
  if (!lines[0]?.startsWith("> <")) return body;
  while (lines.length && lines[0].startsWith(">")) lines.shift();
  if (lines[0] === "") lines.shift();
  return lines.join("\n");
}
const URL_RE = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;
const linkify = (text) => esc(text).replace(URL_RE, (u) => `<a href="${u}" target="_blank">${u}</a>`).replace(/\n/g, "<br>");

function renderBodyHtml(ev, room = null) {
  const c = ev.getContent();
  let html;
  if (c.format === "org.matrix.custom.html" && c.formatted_body) {
    html = sanitizeMessageHtml(c.formatted_body);
  } else {
    const plain = stripPlainReplyFallback(c.body || "").trim();
    // Some clients send a GIF / image as a text message holding only its Matrix address: show the image
    html = MXC_RE.test(plain) ? `<img src="${esc(plain)}" alt="${esc(T("Image"))}">` : linkify(stripPlainReplyFallback(c.body || ""));
  }
  const box = document.createElement("div");
  box.innerHTML = html;
  box.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") || "";
    img.removeAttribute("src");
    // The image is loaded once the message is in the page (see hydrateMedia): this HTML is serialised
    if (src.startsWith("mxc://")) img.dataset.mxc = src;
    if (/^(mxc|https?):\/\//i.test(img.getAttribute("alt") || "")) img.setAttribute("alt", T("Image"));   // never show an address instead of the image
    const emote = img.hasAttribute("data-mx-emoticon") || +img.getAttribute("height") <= 32 && img.hasAttribute("height");
    img.classList.add(emote ? "inline-emote" : "inline-media");
  });
  box.querySelectorAll("a").forEach((a) => {
    a.target = "_blank";
    const target = matrixToTarget(a.getAttribute("href"));
    if (target) {
      let id = target;
      try { id = decodeURIComponent(target); } catch {}
      a.classList.add("pill");
      a.dataset.mx = id;
      if (id === me) a.classList.add("me");
      if (id.startsWith("#") || id.startsWith("!")) {
        a.classList.add("room");
        const via = matrixToVia(a.getAttribute("href"));
        if (via.length) a.dataset.via = via.join(",");
      }
      if (id.startsWith("@")) {
        // the text of a mention is chosen by the sender: the member's real name is shown instead (no impersonation)
        const name = room?.getMember(id)?.name;
        if (name) a.textContent = name;
        if (!a.textContent.startsWith("@")) a.textContent = "@" + a.textContent;
      }
    }
  });
  // "@room" (whole-room mention) shown as a pill, outside code and links; red for the people it notifies
  const roomPill = isAllowedRoomMention(ev) && ev.getSender() !== me ? "pill room-mention me" : "pill room-mention";
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const texts = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/(^|\s)@room\b/.test(n.nodeValue) && !n.parentElement.closest("code, pre, a")) texts.push(n);
  for (const n of texts) {
    const parts = n.nodeValue.split(/(@room\b)/);
    n.replaceWith(...parts.map((p, i) => (i % 2 ? Object.assign(document.createElement("span"), { className: roomPill, textContent: p }) : p)));
  }
  box.querySelectorAll("pre").forEach((pre) => {
    const code = pre.querySelector("code") || pre;
    const lang = (code.className.match(/language-([\w+#-]+)/) || [])[1];
    try {
      if (lang && hljs.getLanguage(lang)) code.innerHTML = hljs.highlight(code.textContent, { language: lang }).value;
      else if (code.textContent.length < 20000) { const r = hljs.highlightAuto(code.textContent); if (r.relevance > 5) code.innerHTML = r.value; }
    } catch {}
    code.classList.add("hljs");
    pre.append(el("button", { class: "copy-code", "data-copy": "1" }, T("Copy")));
    if (lang) pre.append(el("span", { class: "lang" }, lang));
  });
  return box.innerHTML;
}
const BIG_EMOJI_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u;

function reactionsFor(room, ev, thread) {
  const out = new Map();
  const rel = (thread || room).getUnfilteredTimelineSet?.()?.relations || room.relations;
  let annotations = null;
  try { annotations = rel?.getChildEventsForEvent(ev.getId(), "m.annotation", "m.reaction"); } catch {}
  const list = annotations ? annotations.getRelations() : [];
  for (const e of list) {
    if (e.isRedacted()) continue;
    const key = e.getRelation()?.key;
    if (!key) continue;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(e);
  }
  return out;
}

function findEvent(room, id) {
  return room.findEventById(id) || room.getLiveTimeline().getEvents().find((e) => e.getId() === id) || room.getThreads().map((t) => t.findEventById(id)).find(Boolean);
}

const MXC_RE = /^mxc:\/\/[A-Za-z0-9.:[\]-]+\/[A-Za-z0-9_-]+$/;
/** Loads the Matrix images (data-mxc) of a rendered message; a click opens them full size. */
function hydrateMedia(root) {
  for (const img of root.querySelectorAll("img[data-mxc]")) {
    const mxc = img.dataset.mxc;
    const cached = cachedMediaUrl(mxc, 0);
    if (cached) img.src = cached; else mediaUrl(mxc).then((u) => { if (u) img.src = u; });
    if (img.classList.contains("inline-media")) img.addEventListener("click", () => { $("#lightbox-img").src = img.src; $("#lightbox").classList.remove("hidden"); });
  }
}
/** User mentions of a message: Map("@Name" as written in the text → user ID), read from its links. */
function mentionsOf(content) {
  const out = new Map();
  if (content?.format !== "org.matrix.custom.html" || !content.formatted_body) return out;
  const tpl = document.createElement("template");
  tpl.innerHTML = sanitizeMessageHtml(content.formatted_body);
  for (const a of tpl.content.querySelectorAll("a[href]")) {
    let id = matrixToTarget(a.getAttribute("href"));
    try { id = id && decodeURIComponent(id); } catch {}
    if (!id?.startsWith("@")) continue;
    // "@Name" (pticha) or "Name" (some other clients), as it appears in the text
    const t = a.textContent.replace(/^@/, ""), body = content.body || "";
    const name = body.includes("@" + t) ? "@" + t : t;
    if (t && body.includes(name)) out.set(name, id);
  }
  return out;
}
/** Voice message: play / pause, waveform (click to move), time and speed. The sound is loaded on first play. */
function voicePlayer(c, mxc, mime) {
  const total = audioDuration(c);
  const audio = new Audio();
  const bars = readWaveform(c, 60).map((v) => el("span", { style: { height: Math.max(8, Math.round((v / 1024) * 100)) + "%" } }));
  const wave = el("div", { class: "vp-wave", role: "slider", tabindex: "0", "aria-label": T("Position in the voice message"), "aria-valuemin": "0",
    "aria-valuemax": String(Math.round(total / 1000)), "aria-valuenow": "0" }, bars);
  const time = el("span", { class: "vp-time" }, formatDuration(total));
  const play = el("button", { class: "vp-play", title: T("Play the voice message"), "aria-label": T("Play the voice message"), html: icon("play", 18) });
  const speeds = [1, 1.5, 2];
  // the visible speed ("1×") is part of the name read by screen readers
  const speed = el("button", { class: "vp-speed", title: T("Playback speed"), "aria-label": T("Playback speed") + " 1×" }, "1×");
  let loaded = null;
  const load = () => (loaded ||= mediaUrl(mxc, 0, c.file, mime).then((u) => { if (!u) throw new Error(T("Download failed")); audio.src = u; }));
  const paint = () => {
    const d = audio.duration && Number.isFinite(audio.duration) ? audio.duration * 1000 : total;
    const pos = audio.currentTime * 1000;
    const k = d ? Math.round((pos / d) * bars.length) : 0;
    bars.forEach((b, i) => b.classList.toggle("on", i < k));
    time.textContent = formatDuration(audio.paused && !pos ? d : pos);
    wave.setAttribute("aria-valuenow", String(Math.round(pos / 1000)));
  };
  const setPlaying = (on) => { play.innerHTML = icon(on ? "pause" : "play", 18); const l = on ? T("Pause") : T("Play the voice message"); play.title = l; play.setAttribute("aria-label", l); };
  play.addEventListener("click", async () => {
    try { await load(); } catch (e) { return toast(e.message, true); }
    if (audio.paused) audio.play().catch((e) => toast(e.message, true)); else audio.pause();
  });
  speed.addEventListener("click", () => { const s = speeds[(speeds.indexOf(audio.playbackRate) + 1) % speeds.length]; audio.playbackRate = s; speed.textContent = s + "×"; speed.setAttribute("aria-label", T("Playback speed") + " " + s + "×"); });
  const seek = async (ratio) => {
    try { await load(); } catch { return; }
    const d = Number.isFinite(audio.duration) ? audio.duration : total / 1000;
    if (d) { audio.currentTime = Math.max(0, Math.min(d, ratio * d)); paint(); }
  };
  wave.addEventListener("click", (e) => { const r = wave.getBoundingClientRect(); seek((e.clientX - r.left) / r.width); });
  wave.addEventListener("keydown", (e) => {
    const d = (Number.isFinite(audio.duration) ? audio.duration : total / 1000) || 1;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); seek((audio.currentTime + (e.key === "ArrowRight" ? 5 : -5)) / d); }
  });
  audio.addEventListener("play", () => setPlaying(true));
  audio.addEventListener("pause", () => setPlaying(false));
  audio.addEventListener("ended", () => { setPlaying(false); audio.currentTime = 0; paint(); });
  audio.addEventListener("timeupdate", paint);
  return el("div", { class: "voice-player" }, play, wave, time, speed);
}
function attachmentEl(ev) {
  const c = ev.getContent();
  const mxc = c.url || c.file?.url;
  if (!mxc) return null;
  const box = el("div", { class: "m-attach" });
  const t = ev.getType() === "m.sticker" ? "m.image" : c.msgtype;
  const mime = c.info?.mimetype || c.file?.mimetype || "";
  if (t === "m.image") {
    const isGif = /gif/i.test(mime) || /\.gif$/i.test(c.body || "");
    const urlBody = /^(mxc|https?):\/\//i.test(c.body || "");               // some clients put the media address as the caption
    const img = el("img", { alt: urlBody ? (isGif ? "GIF" : T("Image")) : c.body || "", loading: "lazy" });
    if (c.info?.h && c.info?.w) {
      const r = Math.min(480 / c.info.w, 360 / c.info.h, 1);
      img.style.width = Math.round(c.info.w * r) + "px";
      img.style.height = Math.round(c.info.h * r) + "px";
    }
    const thumbMxc = c.info?.thumbnail_url || c.info?.thumbnail_file?.url;
    const p = !isGif && thumbMxc ? mediaUrl(thumbMxc, 0, c.info?.thumbnail_file, c.info?.thumbnail_info?.mimetype) : Promise.resolve(null);
    p.then((u) => u || mediaUrl(mxc, 0, c.file, mime)).then((u) => { if (u) img.src = u; });
    img.addEventListener("click", async () => {
      $("#lightbox-img").src = await mediaUrl(mxc, 0, c.file, mime);
      $("#lightbox").classList.remove("hidden");
    });
    if (c.body && !urlBody && !/^(image|clipboard)[\w.-]*\.(png|jpe?g|gif|webp)$/i.test(c.body) && ev.getType() !== "m.sticker") box.append(el("div", { class: "att-title" }, c.body));
    box.append(el("div", { class: "img-wrap" }, img));
  } else if (t === "m.video") {
    const v = el("video", { controls: true, preload: "metadata" });
    mediaUrl(mxc, 0, c.file, mime).then((u) => { if (u) v.src = u; });
    box.append(el("div", { class: "att-title" }, c.body || ""), v);
  } else if (t === "m.audio" && isVoiceMessage(c)) {
    box.append(voicePlayer(c, mxc, mime));
  } else if (t === "m.audio") {
    const a = el("audio", { controls: true });
    mediaUrl(mxc, 0, c.file, mime).then((u) => { if (u) a.src = u; });
    box.append(a);
  } else {
    const link = el("a", { class: "m-file", title: T("Download") },
      el("span", { class: "fi", html: icon("file", 28) }),
      el("span", { style: { minWidth: 0 } }, el("span", { class: "fn" }, c.body || T("file")), el("small", {}, [fmtSize(c.info?.size), mime.split("/")[1]?.toUpperCase()].filter(Boolean).join(" · "))),
      el("span", { html: icon("download", 18), style: { color: "var(--text-muted)" } }));
    link.addEventListener("click", () => downloadAttachment(c));
    box.append(link);
    // text file (e.g. a message too long, sent as .txt): read in pticha, as plain text
    if (mime === "text/plain" && !(c.info?.size > TEXT_VIEW_MAX)) box.append(el("button", { class: "btn secondary small txt-read", onclick: () => readTextAttachment(c) }, T("Read")));
  }
  return box;
}
const TEXT_VIEW_MAX = 2 * 1024 * 1024;
/** Shows a text attachment in a dialog (plain text only: nothing in it is interpreted). */
async function readTextAttachment(c) {
  const u = await mediaUrl(c.url || c.file?.url, 0, c.file, "text/plain");
  let text = null;
  try { if (u) { const b = await (await fetch(u)).blob(); if (b.size <= TEXT_VIEW_MAX) text = new TextDecoder("utf-8").decode(await b.arrayBuffer()); } } catch {}
  if (text == null) return toast(T("Download failed"), true);
  modal(c.body || T("file"), el("pre", { class: "txt-view", tabindex: "0" }, text),
    [[T("Download"), "secondary", () => { downloadAttachment(c); return KEEP; }], [T("Close"), "primary", null]], { wide: true });
}
async function downloadAttachment(c) {
  const u = await mediaUrl(c.url || c.file?.url, 0, c.file, c.info?.mimetype);
  if (!u) return toast(T("Download failed"), true);
  const a = el("a", { href: u, download: c.body || T("file") });
  document.body.append(a); a.click(); a.remove();
}

function linkPreviewEl(ev, room) {
  if (!prefs.urlPreviews || room.hasEncryptionStateEvent()) return null;
  const c = ev.getContent();
  if (c.msgtype !== "m.text" && c.msgtype !== "m.notice") return null;
  const url = (stripPlainReplyFallback(c.body || "").match(URL_RE) || [])[0];
  if (!url || /^https:\/\/matrix\.to\//.test(url)) return null;
  const box = el("div", { class: "m-preview hidden" });
  const key = url;
  if (!previewCache.has(key)) previewCache.set(key, client.getUrlPreview(url, ev.getTs()).catch(() => null));
  previewCache.get(key).then((p) => {
    if (!p || (!p["og:title"] && !p["og:description"])) return;
    box.innerHTML = "";
    if (p["og:image"]?.startsWith("mxc://")) { const img = el("img", { alt: "" }); mediaUrl(p["og:image"], 96).then((u) => u && (img.src = u)); box.append(img); }
    box.append(el("div", {}, el("a", { href: url, target: "_blank" }, el("b", {}, p["og:title"] || url)), el("small", {}, p["og:description"] || "")));
    box.classList.remove("hidden");
  });
  return box;
}

function powerLabel(room, userId) {
  const pl = room.getMember(userId)?.powerLevel ?? 0;
  return pl >= 100 ? T("Admin") : pl >= 50 ? T("Moderator") : null;
}

/** Computes, for a list of events, the index read by every other member. */
function readIndexes(room, evs) {
  const members = room.getJoinedMembers();
  if (members.length > 60) return null;
  const idx = new Map(evs.map((e, i) => [e.getId(), i]));
  const out = [];
  for (const m of members) {
    if (m.userId === me) continue;
    const rid = room.getEventReadUpTo(m.userId, true);
    let i = rid != null ? idx.get(rid) : undefined;
    if (i === undefined) i = rid && evs.length && room.hasUserReadEvent(m.userId, evs[evs.length - 1].getId()) ? evs.length - 1 : -1;
    out.push([m.userId, i]);
  }
  return out;
}

function threadSummaryEl(room, ev) {
  const thread = room.getThread(ev.getId()) || ev.getThread?.();
  if (!thread || !thread.length || thread.id !== ev.getId()) return null;
  const last = thread.replyToEvent;
  const senders = [...new Set(thread.events.filter((e) => e.getId() !== ev.getId()).map((e) => e.getSender()))].slice(-3);
  const unread = room.getThreadUnreadNotificationCount(thread.id, sdk.NotificationCountType.Total) > 0;
  return el("div", { class: "m-thread-info" },
    el("button", { class: "btn primary", onclick: () => openThread(thread.id) }, T("View thread")),
    el("span", { class: "avs" }, senders.map((s) => userAvatar(s, 20, room))),
    el("span", { class: "meta" }, el("b", {}, tp(thread.length, "{0} reply", "{0} replies")), last ? ` · ${fmtAgo(last.getTs())}` : ""),
    unread ? el("span", { class: "tdot", title: T("New replies") }) : null);
}

const mentionCache = new WeakMap();
/** Whole-room mention (@room) that the sender is allowed to make, according to the room's current setting. */
/**
 * May this user notify the whole room (@room)? Computed as the Matrix specification says (creators of version 12 rooms,
 * room without power levels event…); the SDK's answer is kept when it allows it, so that pticha never forbids what
 * the server accepts. Returns the details for the diagnostic.
 */
function notifyRights(room, userId) {
  const create = room.currentState.getStateEvents("m.room.create", "");
  const cc = create?.getContent() || {};
  const pl = room.currentState.getStateEvents("m.room.power_levels", "")?.getContent() || null;
  const r = roomNotifyRights({ userId, roomVersion: cc.room_version || (create ? "1" : null), createSender: create?.getSender(),
    additionalCreators: cc.additional_creators, powerLevels: pl });
  const sdk = room.currentState.mayTriggerNotifOfType("room", userId);
  return { ...r, sdk, allowed: r.allowed || sdk, roomVersion: cc.room_version || (create ? "1" : T("unknown")), createKnown: !!create,
    member: room.getMember(userId)?.membership || null, sdkLevel: room.getMember(userId)?.powerLevel ?? null, pl };
}
function isAllowedRoomMention(ev) {
  const c = ev.getContent();
  const room = client.getRoom(ev.getRoomId());
  const asked = c["m.mentions"] ? c["m.mentions"].room === true : /(^|\s)@room\b/.test(c.body || "");
  return asked && !!room && notifyRights(room, ev.getSender()).allowed;
}
function isMention(ev) {
  if (ev.getSender() === me) return false;
  // the room setting is part of the key: allowing @room later highlights the messages already shown
  const k = ev.getType() + (ev.isDecryptionFailure() ? "!" : "") + (client.getRoom(ev.getRoomId())?.currentState.getStateEvents("m.room.power_levels", "")?.getId() || "");
  const c = mentionCache.get(ev);
  if (c && c.k === k) return c.v;
  const v = !!client.getPushActionsForEvent(ev)?.tweaks?.highlight || isAllowedRoomMention(ev);
  mentionCache.set(ev, { k, v });
  return v;
}
function messageKey(ev, ctx, seq, mention, read, reacts) {
  const thread = ctx.room.getThread(ev.getId());
  return [ev.getId(), ev.status, ev.isRedacted(), ev.isDecryptionFailure(), ev.isBeingDecrypted(), ev.getType(), ev.replacingEventId(), ev.replacingEvent()?.getId(), ev.getContent()?.body?.length,
    [...reacts].map(([k, l]) => k + l.length + l.some((r) => r.getSender() === me)).join(), thread ? thread.length + "/" + thread.replyToEvent?.getId() : "", seq, mention, read, ev.sender?.name, ctx.inThread].join("|");
}

function renderMessage(ev, ctx, seq, read, readBy = []) {
  const { room } = ctx;
  const c = ev.getContent();
  const type = ev.getType();
  const name = ev.sender?.name || ev.getSender();
  const mention = isMention(ev);
  const reacts = reactionsFor(room, ev, ctx.thread);
  const key = messageKey(ev, ctx, seq, mention, read, reacts) + "|" + readBy.join(",");
  const cached = nodeCache.get(ev.getId() + (ctx.inThread ? "|t" : ""));
  if (cached && cached.key === key) return cached.node;

  const row = el("div", { class: "msg" + (seq ? " seq" : "") + (mention ? " mention" : ""), "data-id": ev.getId() });
  const left = el("div", { class: "m-left" });
  if (seq) left.append(el("span", { class: "m-time-side" }, fmtTime(ev.getTs())));
  else {
    const av = userAvatar(ev.getSender(), 36, room);
    av.style.cursor = "pointer";
    av.addEventListener("click", () => showUser(ev.getSender()));
    left.append(av);
  }
  row.append(left);
  const main = el("div", { class: "m-main" });
  if (!seq) {
    const role = powerLabel(room, ev.getSender());
    main.append(el("div", { class: "m-head" },
      el("span", { class: "m-name", onclick: () => showUser(ev.getSender()) }, name),
      el("span", { class: "m-user" }, ev.getSender().split(":")[0]),
      role ? el("span", { class: "m-role" }, role) : null,
      el("span", { class: "m-time", title: new Date(ev.getTs()).toLocaleString(locale()) }, fmtTime(ev.getTs())),
      ev.replacingEventId() ? el("span", { class: "m-edited", title: T("Edited"), html: icon("edit", 12) + T("edited") }) : null));
  }
  if (ev.replyEventId && !(ctx.inThread && c["m.relates_to"]?.is_falling_back)) {
    const orig = findEvent(room, ev.replyEventId);
    const q = el("div", { class: "m-quote", onclick: () => scrollToEvent(ev.replyEventId) });
    const quote = (orig, name) => q.replaceChildren(el("div", { class: "q-head" }, userAvatar(orig.getSender(), 16, room), el("b", {}, name), el("span", {}, fmtShort(orig.getTs()))), el("div", { class: "q-body" }, eventPreviewText(orig)));
    if (orig) quote(orig, orig.sender?.name || orig.getSender());
    else {
      q.append(el("div", { class: "q-body" }, T("Quoted message")));
      // not loaded in the view: fetched from the server and shown once decrypted
      const rc = roomClient(room);
      rc.fetchRoomEvent(room.roomId, ev.replyEventId).then(async (raw) => {
        const fetched = new sdk.MatrixEvent(raw);
        await rc.decryptEventIfNeeded(fetched).catch(() => {});
        quote(fetched, room.getMember(fetched.getSender())?.name || fetched.getSender());
      }).catch(() => {});
    }
    main.append(q);
  }
  const body = el("div", { class: "m-body" });
  if (ev.isRedacted()) { body.classList.add("muted"); body.textContent = T("This message was deleted"); }
  else if (ev.isDecryptionFailure()) { body.classList.add("muted"); body.innerHTML = T("Unable to decrypt this message. <a href=\"#\" data-act=\"security\">Verify this device</a>"); }
  else if (type === "m.room.encrypted") { body.classList.add("muted"); body.textContent = T("Decrypting…"); }
  else if (isPollStart(type)) main.append(pollCard(ev, room));
  else if (type === "m.sticker" || ["m.image", "m.file", "m.video", "m.audio"].includes(c.msgtype)) {
    const att = attachmentEl(ev);
    if (att) main.append(att);
    if (c.filename && c.body && c.body !== c.filename) body.innerHTML = renderBodyHtml(ev, room);
  } else {
    body.innerHTML = renderBodyHtml(ev, room);
    if (c.msgtype === "m.notice") body.classList.add("notice");
    if (c.msgtype === "m.emote") { body.classList.add("emote"); body.innerHTML = "* " + esc(name) + " " + body.innerHTML; }
    const plain = stripPlainReplyFallback(c.body || "").trim();
    if (plain && [...plain].length <= 8 && BIG_EMOJI_RE.test(plain) && !/[0-9#*]/.test(plain)) body.classList.add("big-emoji");
  }
  hydrateMedia(body);
  if (seq && ev.replacingEventId()) body.append(" ", el("span", { class: "m-edited", html: icon("edit", 12) + T("edited") }));
  const st = ev.status;
  if (st === "sending" || st === "queued" || st === "encrypting") body.classList.add("pending");
  if (body.innerHTML) main.append(body);
  if (st === "not_sent") main.append(el("div", { class: "m-failed" }, T("Failed to send."),
    el("a", { href: "#", onclick: (e) => { e.preventDefault(); client.resendEvent(ev, room); } }, T("Retry")),
    el("a", { href: "#", onclick: (e) => { e.preventDefault(); client.cancelPendingEvent(ev); } }, T("Cancel"))));
  const pv = !ev.isRedacted() && linkPreviewEl(ev, room);
  if (pv) main.append(pv);

  if (reacts.size) {
    const rb = el("div", { class: "reactions" });
    for (const [k, list] of reacts) {
      const mine = list.find((r) => r.getSender() === me);
      // Custom emoji reaction (key = image address, sent by some clients): image + short name, never the address
      const custom = MXC_RE.test(k), shortcode = custom ? reactionShortcode(list) : "";
      const label = custom ? el("img", { class: "inline-emote", "data-mxc": k, alt: shortcode || T("Custom emoji") }) : k;
      rb.append(el("button", { class: "reaction" + (mine ? " mine" : ""), title: list.map((r) => r.sender?.name || r.getSender()).join(", ") + T(" reacted with ") + (custom ? shortcode || T("Custom emoji") : k),
        onclick: () => (mine ? client.redactEvent(room.roomId, mine.getId()).catch((e) => toast(e.message, true)) : react(ev, k, shortcode)) }, label, el("span", {}, list.length)));
    }
    rb.append(el("button", { class: "reaction add", title: T("Add a reaction"), html: icon("emoji-add", 16), onclick: (e) => openEmojiPicker(e.currentTarget, (em) => react(ev, em)) }));
    hydrateMedia(rb);
    main.append(rb);
  }
  if (!ctx.inThread) { const ts = threadSummaryEl(room, ev); if (ts) main.append(ts); }
  if (readBy.length) {
    const names = readBy.map((u) => room.getMember(u)?.name || u);
    main.append(el("button", { class: "m-readers", title: T("Read by {0}", names.join(", ")), "aria-label": T("Read by {0}", names.join(", ")), onclick: () => showReadBy(room, ev) },
      readBy.slice(0, 6).map((u) => userAvatar(u, 16, room)), readBy.length > 6 ? el("span", { class: "more" }, "+" + (readBy.length - 6)) : null));
  }
  row.append(main);

  if (read !== null && read !== undefined && !ev.getId().startsWith("~")) {
    row.append(el("span", { class: "m-receipt" + (read ? " read" : ""), title: read ? T("Message read") : T("Message sent"), html: icon(read ? "check-double" : "check", 16) }));
  }
  if (!ev.isRedacted() && !ev.getId().startsWith("~") && room.getMyMembership() === "join") {
    const tb = el("div", { class: "m-toolbar" });
    tb.append(el("button", { title: T("Add a reaction"), html: icon("emoji-add", 18), onclick: (e) => openEmojiPicker(e.currentTarget, (em) => react(ev, em)) }));
    if (!ctx.inThread && isMessageEvent(ev)) tb.append(el("button", { title: T("Reply in thread"), html: icon("reply-thread", 18), onclick: () => openThread(ev.getId()) }));
    tb.append(el("button", { title: T("Quote"), html: icon("quote", 18), onclick: () => (ctx.inThread ? threadComposer : mainComposer)?.setReply(ev) }));
    if (isMessageEvent(ev) && !ev.getId().startsWith("~")) tb.append(el("button", { title: T("Remind me"), "aria-label": T("Remind me"), html: icon("clock", 18), onclick: (e) => reminderMenu(e.currentTarget, ev) }));
    tb.append(el("button", { title: T("More options"), html: icon("kebab", 18), onclick: (e) => {
      row.classList.add("menu-open");
      const r = e.currentTarget.getBoundingClientRect();
      showMenu(r.right - 240, r.bottom + 4, messageMenuItems(ev, ctx), { onClose: () => row.classList.remove("menu-open") });
    } }));
    row.append(tb);
  }
  nodeCache.set(ev.getId() + (ctx.inThread ? "|t" : ""), { key, node: row });
  return row;
}

function renderSystem(ev) {
  const parts = systemText(ev);
  if (!parts) return null;
  return el("div", { class: "msg system", "data-id": ev.getId() },
    el("div", { class: "m-left" }, userAvatar(ev.getType() === "m.room.member" ? ev.getStateKey() : ev.getSender(), 20, client.getRoom(ev.getRoomId()))),
    el("div", { class: "m-sys" }, el("b", {}, parts[0] || ""), parts[1], " ", el("span", { class: "m-time" }, fmtTime(ev.getTs()))));
}

/** Builds the list of nodes for a sequence of events (room or thread). */
/** Decorative node reused between renderings (separators, headers). */
const decoCache = new Map();
function cachedNode(key, make) {
  let n = decoCache.get(key);
  if (!n) { n = make(); decoCache.set(key, n); }
  return n;
}
function buildEventNodes(evs, ctx) {
  const out = [];
  const readers = readIndexes(ctx.room, evs);
  // avatars of the readers under the last message each one has read (main timeline; a read
  // position on a system event goes to the message just before)
  const readBy = new Map();
  if (readers && !ctx.inThread) {
    const lastMsg = [];
    evs.forEach((e, i) => { lastMsg[i] = isMessageEvent(e) ? i : (i ? lastMsg[i - 1] : -1); });
    for (const [u, ri] of readers) {
      const at = ri >= 0 ? lastMsg[ri] : -1;
      if (at >= 0) readBy.set(at, [...(readBy.get(at) || []), u]);
    }
  }
  let prev = null, prevDay = null;
  evs.forEach((ev, i) => {
    const day = new Date(ev.getTs()).toDateString();
    if (day !== prevDay) { out.push(cachedNode((ctx.inThread ? "t|" : "m|") + "day|" + day + "|" + fmtDay(ev.getTs()), () => el("div", { class: "divider" }, fmtDay(ev.getTs())))); prevDay = day; prev = null; }
    if (!ctx.inThread && ev.getId() === firstUnreadId && i > 0) { out.push(cachedNode("unread|" + firstUnreadId, () => el("div", { class: "divider unread" }, T("Unread messages")))); prev = null; }
    if (!isMessageEvent(ev)) {
      const n = renderSystem(ev);
      if (n) out.push(n);
      prev = null;
      return;
    }
    const seq = !!prev && prev.getSender() === ev.getSender() && ev.getTs() - prev.getTs() < 5 * 60000 && !ev.replyEventId && !ctx.room.getThread(prev.getId())?.length;
    prev = ev;
    let read = null;
    if (readers) read = readers.every(([u, ri]) => u === ev.getSender() || ri >= i) && (ev.getSender() !== me || readers.length > 0);
    out.push(renderMessage(ev, ctx, seq, read, readBy.get(i) || []));
  });
  return out;
}

function isAtBottom(tl) { return tl.scrollHeight - tl.scrollTop - tl.clientHeight < 60; }

function renderTimeline(forceBottom = false) { return timed("timeline", () => renderTimelineImpl(forceBottom)); }
function renderTimelineImpl(forceBottom = false) {
  const room = client?.getRoom(currentRoomId);
  if (!room) return;
  const tl = $("#timeline");
  const atBottom = forceBottom || isAtBottom(tl);
  const fromBottom = tl.scrollHeight - tl.scrollTop;
  const evs = [...room.getLiveTimeline().getEvents(), ...room.getPendingEvents().filter((e) => !e.threadRootId)].filter(isDisplayable);
  const nodes = [];
  if (room.getLiveTimeline().getPaginationToken(sdk.EventTimeline.BACKWARDS)) nodes.push(cachedNode("loading|" + room.roomId, () => el("div", { class: "tl-info" }, T("Loading earlier messages…"))));
  else nodes.push(cachedNode("start|" + room.roomId + "|" + roomName(room), () => el("div", { class: "tl-start" }, roomAvatar(room, 40), el("h2", { class: "tl-start-title" }, roomName(room)), el("p", {}, isDM(room) ? T("Beginning of your conversation with {0}.", roomName(room)) : T("Beginning of the room {0}.", roomName(room))))));
  nodes.push(...buildEventNodes(evs, { room, inThread: false }));
  reconcile(tl, nodes);
  if (atBottom) tl.scrollTop = tl.scrollHeight;
  else tl.scrollTop = tl.scrollHeight - fromBottom;
  markFound(tl);
  if (found.id && Date.now() < found.until) tl.querySelector(`.msg[data-id="${CSS.escape(found.id)}"]`)?.scrollIntoView({ block: "center" });
  $("#jump-bottom").classList.toggle("hidden", isAtBottom(tl));
}

function bindTimelineClicks(container) {
  container.addEventListener("click", (e) => {
    const pill = e.target.closest("a.pill");
    if (pill) { e.preventDefault(); const id = pill.dataset.mx; if (id.startsWith("@")) showUser(id); else joinAndOpen(id, { confirm: true, via: (pill.dataset.via || "").split(",").filter(Boolean) }); return; }
    const cp = e.target.closest("[data-copy]");
    if (cp) { navigator.clipboard.writeText(cp.parentElement.querySelector("code")?.textContent || ""); cp.textContent = T("Copied ✓"); setTimeout(() => (cp.textContent = T("Copy")), 1500); return; }
    if (e.target.closest("[data-act=security]")) { e.preventDefault(); securityModal(); }
  });
}
bindTimelineClicks($("#timeline"));
bindTimelineClicks($("#cb-body"));

// Message reached from a search, a mention, a pin…: highlighted until the next jump or room change, and kept in
// view for a few seconds while the timeline is redrawn (receipts, older messages loading), which otherwise brought
// the view back to the bottom
let found = { id: null, until: 0, focus: false };
function markFound(container = document) {
  for (const n of container.querySelectorAll(".msg.found")) if (n.dataset.id !== found.id) n.classList.remove("found");
  if (!found.id) return;
  for (const n of container.querySelectorAll(`.msg[data-id="${CSS.escape(found.id)}"]`)) {
    n.classList.add("found");
    // a redraw replaced the focused message: the focus comes back to it (never taken from a field the user is in)
    if (found.focus && (!document.activeElement || document.activeElement === document.body)) { n.tabIndex = -1; n.focus({ preventScroll: true }); }
  }
}
function clearFound() { found = { id: null, until: 0, focus: false }; markFound(); }
/** Scrolls to a message of the timeline (or of the open thread), highlights it; focus: the message takes the keyboard focus. */
function scrollToEvent(id, { focus = false, inThread = false } = {}) {
  const sel = `.msg[data-id="${CSS.escape(id)}"]`;
  const n = inThread ? $("#cb-body " + sel) : $("#timeline " + sel) || $("#cb-body " + sel);
  if (!n) return toast(T("This message is not loaded in the view."));
  found = { id, until: Date.now() + 5000, focus };
  markFound();
  n.scrollIntoView({ block: "center" });                   // instant: an animated scroll was interrupted by redraws
  if (focus) { n.tabIndex = -1; n.focus({ preventScroll: true }); }
}

let loadingMore = false;
async function loadMore(room) {
  if (loadingMore || !room.getLiveTimeline().getPaginationToken(sdk.EventTimeline.BACKWARDS)) return;
  loadingMore = true;
  try { await client.scrollback(room, 40); } catch (e) { console.warn(e); }
  loadingMore = false;
  if (room.roomId === currentRoomId) renderTimeline();
}
$("#timeline").addEventListener("scroll", () => {
  const tl = $("#timeline");
  if (tl.scrollTop < 300 && currentRoomId) loadMore(client.getRoom(currentRoomId));
  $("#jump-bottom").classList.toggle("hidden", isAtBottom(tl));
  if (isAtBottom(tl) && currentRoomId && document.hasFocus()) markRead(client.getRoom(currentRoomId));
});
$("#jump-bottom").addEventListener("click", () => { clearFound(); const tl = $("#timeline"); tl.scrollTop = tl.scrollHeight; });
window.addEventListener("focus", () => { if (currentRoomId && isAtBottom($("#timeline"))) markRead(client.getRoom(currentRoomId)); });

// ---------- message actions ----------
/** Short name of a custom emoji reaction (":party:"), as given by the clients that send them. */
function reactionShortcode(list) {
  for (const r of list) {
    const c = r.getContent();
    const sc = c["com.beeper.reaction.shortcode"] || c.shortcode;
    if (typeof sc === "string" && sc.trim()) return sc.trim().slice(0, 100);
  }
  return "";
}
/** Deletes a message for everyone, after confirmation; true when the user confirmed. */
async function confirmDeleteMessage(ev) {
  if (!await confirmModal(T("Delete the message"), T("This message will be deleted for all participants. This cannot be undone."), T("Delete"), true)) return false;
  roomClient(client.getRoom(ev.getRoomId())).redactEvent(ev.getRoomId(), ev.getId()).catch((e) => toast(e.data?.error || e.message, true));
  return true;
}
async function react(ev, key, shortcode = "") {
  const room = client.getRoom(ev.getRoomId());
  if (reactionsFor(room, ev).get(key)?.some((r) => r.getSender() === me)) return;
  try {
    const content = { "m.relates_to": { rel_type: "m.annotation", event_id: ev.getId(), key } };
    if (shortcode) content["com.beeper.reaction.shortcode"] = shortcode;       // same short name as the other reactions
    await client.sendEvent(ev.getRoomId(), ev.threadRootId || null, "m.reaction", content);
    if (MXC_RE.test(key)) return;                                               // not an emoji of the picker
    const recent = JSON.parse(localStorage.getItem("pticha.recentEmojis") || "[]").filter((x) => x !== key);
    localStorage.setItem("pticha.recentEmojis", JSON.stringify([key, ...recent].slice(0, 18)));
  } catch (e) { toast(e.message, true); }
}

function messageMenuItems(ev, ctx) {
  const room = ctx.room;
  const mine = ev.getSender() === me;
  const canRedact = mine || room.currentState.maySendRedactionForEvent(ev, me);
  const c = ev.getContent();
  const isText = ["m.text", "m.emote", "m.notice"].includes(c.msgtype);
  const pinned = room.currentState.getStateEvents("m.room.pinned_events", "")?.getContent()?.pinned || [];
  const isPinned = pinned.includes(ev.getId());
  const canPin = room.currentState.maySendStateEvent("m.room.pinned_events", me);
  const composer = ctx.inThread ? threadComposer : mainComposer;
  return [
    !ctx.inThread && isMessageEvent(ev) ? { icon: "reply-thread", label: T("Reply in thread"), action: () => openThread(ev.getId()) } : null,
    { icon: "quote", label: T("Quote"), action: () => composer?.setReply(ev) },
    { icon: "forward", label: T("Forward"), action: () => forwardModal(ev) },
    isMessageEvent(ev) ? { icon: "bookmark", label: isSaved(savedOf(accOf(room)), ev.getId()) ? T("Remove from saved messages") : T("Save for later"), action: () => toggleSave(room, ev) } : null,
    "-",
    isText ? { icon: "copy", label: T("Copy text"), action: () => navigator.clipboard.writeText(stripPlainReplyFallback(c.body || "")) } : null,
    { icon: "link", label: T("Copy link"), action: () => navigator.clipboard.writeText(`https://matrix.to/#/${ev.getRoomId()}/${ev.getId()}`) },
    canPin ? { icon: "pin", label: isPinned ? T("Unpin") : T("Pin"), action: () => togglePin(room, ev, isPinned) } : null,
    !ctx.inThread ? { icon: "unread", label: T("Mark as unread"), action: () => markUnread(room) } : null,
    { icon: "eye", label: T("Read by"), action: () => showReadBy(room, ev) },
    (c.msgtype === "m.image" || ev.getType() === "m.sticker") && !ev.isRedacted() ? { icon: "gif", label: T("Add to my GIFs"), action: () => addToMyGifs(ev) } : null,
    mine && isText ? { icon: "edit", label: T("Edit"), action: () => composer?.setEdit(ev) } : null,
    canRedact ? "-" : null,
    canRedact ? { icon: "trash", label: T("Delete"), danger: true, action: () => confirmDeleteMessage(ev) } : null,
    "-",
    { icon: "code", label: T("View source"), action: () => modal(T("Message source"), el("pre", { style: { whiteSpace: "pre-wrap", fontSize: "12px", maxHeight: "60vh", overflow: "auto", fontFamily: "var(--mono)" } }, JSON.stringify(ev.getEffectiveEvent(), null, 2)), [[T("Close"), "secondary", null]], { wide: true }) },
  ];
}

// ----- Saved messages ("read later"): bookmarks kept in the profile of the account that sees the room -----
const savedOf = (acc) => normalizeSaved(acc?.client?.getAccountData(SAVED_EVENT)?.getContent());
const savedCount = () => accounts.reduce((n, acc) => n + savedOf(acc).length, 0);
async function saveSavedList(acc, items) {
  try { await acc.client.setAccountData(SAVED_EVENT, { items }); return true; }
  catch (e) { toast(e.data?.error || e.message, true); return false; }
}
async function toggleSave(room, ev) {
  const acc = accOf(room);
  if (!acc) return;
  const list = toggleSaved(savedOf(acc), room.roomId, ev.getId());
  if (await saveSavedList(acc, list)) toast(isSaved(list, ev.getId()) ? T("Message saved: avatar menu → Saved messages") : T("Removed from saved messages"), "ok");
}
/** Saved messages of every account, most recent first: open one, or remove it from the list. */
async function savedModal() {
  const list = el("div", { class: "saved-list", role: "list" });
  const render = async () => {
    const items = accounts.flatMap((acc) => savedOf(acc).map((it) => ({ ...it, acc }))).sort((a, b) => b.ts - a.ts);
    if (!items.length) return list.replaceChildren(el("div", { class: "empty" }, T("No saved message. In a message's menu, choose “Save for later”.")));
    const rows = await Promise.all(items.map(async (it) => {
      const room = it.acc.client.getRoom(it.roomId);
      let ev = room && findEvent(room, it.eventId);
      if (room && !ev) {
        try { ev = new sdk.MatrixEvent(await it.acc.client.fetchRoomEvent(it.roomId, it.eventId)); await it.acc.client.decryptEventIfNeeded(ev); } catch { ev = null; }
      }
      const remove = el("button", { class: "btn small secondary", title: T("Remove from saved messages"), "aria-label": T("Remove from saved messages"), html: icon("trash", 16),
        onclick: async (e) => { e.stopPropagation(); if (await saveSavedList(it.acc, removeSaved(savedOf(it.acc), it.eventId))) render(); } });
      const head = ev ? el("div", { class: "m-head" }, userAvatar(ev.getSender(), 20, room), el("span", { class: "m-name" }, ev.sender?.name || room?.getMember(ev.getSender())?.name || ev.getSender()),
        el("span", { class: "hit-room" }, "· " + (room ? roomName(room) : it.roomId)), el("span", { class: "m-time" }, new Date(ev.getTs()).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })))
        : el("div", { class: "m-head" }, el("span", { class: "m-name" }, room ? roomName(room) : T("Room left")));
      const body = el("div", { class: "m-body" }, ev ? eventPreviewText(ev).slice(0, 300) : T("This message is no longer available."));
      const open = ev && room ? () => { closeTopModal(); jumpToEvent(it.roomId, it.eventId, it.acc.rec.id, ev.threadRootId); } : null;
      return el("div", { class: "search-hit saved-hit", role: "listitem", tabindex: open ? "0" : null, onclick: open,
        onkeydown: (e) => { if (e.key === "Enter" && open) open(); } }, el("div", { class: "saved-main" }, head, body), remove);
    }));
    list.replaceChildren(...rows);
  };
  render();
  modal(T("Saved messages"), [list], [[T("Close"), "primary", null]], { wide: true });
}

async function togglePin(room, ev, isPinned) {
  const cur = room.currentState.getStateEvents("m.room.pinned_events", "")?.getContent()?.pinned || [];
  const pinned = isPinned ? cur.filter((x) => x !== ev.getId()) : [...cur, ev.getId()];
  try { await client.sendStateEvent(room.roomId, "m.room.pinned_events", { pinned }, ""); toast(isPinned ? T("Message unpinned") : T("Message pinned"), "ok"); }
  catch (e) { toast(e.data?.error || e.message, true); }
}

function showReadBy(room, ev) {
  const readers = room.getJoinedMembers().filter((m) => m.userId !== ev.getSender() && room.hasUserReadEvent(m.userId, ev.getId()));
  modal(T("Read by"), readers.length ? readers.map((m) => el("div", { class: "dir-row" }, userAvatar(m.userId, 28, room), el("div", { class: "mn" }, el("div", {}, m.name), el("div", {}, m.userId))))
    : el("p", {}, T("Nobody has read this message yet.")), [[T("Close"), "secondary", null]]);
}

async function forwardModal(ev) {
  const search = el("input", { placeholder: T("Search for a conversation") });
  const list = el("div", { style: { marginTop: "8px", maxHeight: "50vh", overflow: "auto" } });
  const render = () => {
    const q = search.value.toLowerCase();
    list.innerHTML = "";
    client.getVisibleRooms().filter((r) => r.getMyMembership() === "join" && !r.isSpaceRoom() && roomName(r).toLowerCase().includes(q)).sort((a, b) => lastActivity(b) - lastActivity(a)).slice(0, 30).forEach((r) => {
      list.append(el("div", { class: "dir-row" }, roomAvatar(r, 28), el("div", { class: "mn" }, el("div", {}, roomName(r))),
        el("button", { class: "btn small primary", onclick: async (e) => {
          const btn = e.currentTarget;
          // Message from an encrypted conversation to an unencrypted room: its content (and the key of any
          // attachment) would be readable by the server there → explicit confirmation
          const srcEnc = await isRoomEncrypted(ev.getRoomId()), dstEnc = await isRoomEncrypted(r.roomId);
          if (srcEnc && !dstEnc && !(await confirmModal(T("Forwarding to an unencrypted room"), T("“{0}” is not end-to-end encrypted. This message comes from an encrypted conversation and will be readable there by the server{1}. Continue?", roomName(r), ev.getContent().file ? T(", and the attachment") : ""), T("Forward"), true))) return;
          btn.disabled = true;
          const content = { ...ev.getContent() };
          delete content["m.relates_to"];
          try { await client.sendMessage(r.roomId, content); e.target.textContent = T("Sent ✓"); } catch (err) { toast(err.message, true); }
        } }, T("Send"))));
    });
  };
  search.addEventListener("input", render);
  render();
  modal(T("Forward the message"), [search, list], [[T("Close"), "secondary", null]]);
}

// ======================================================================
//  Composer
// ======================================================================
// Drafts: encrypted on disk (AES-GCM, key protected by the operating system); without system protection,
// they stay in memory only (never written in clear)
const drafts = {};
let draftsTimer = null;
async function loadDrafts() {
  const raw = localStorage.getItem("pticha.drafts");
  if (!raw) return;
  try {
    const key = await sessionKey();
    const o = JSON.parse(raw);
    if (o?.v === 2) { if (key) Object.assign(drafts, await openJson(key, o)); }
    else { Object.assign(drafts, o); await persistDrafts(); }       // former plaintext format: encrypted on the fly
  } catch (e) { console.warn("unreadable drafts", e); localStorage.removeItem("pticha.drafts"); }
}
async function persistDrafts() {
  clearTimeout(draftsTimer);
  const key = await sessionKey();
  if (!key || !Object.keys(drafts).length) return localStorage.removeItem("pticha.drafts");
  localStorage.setItem("pticha.drafts", JSON.stringify(await sealJson(key, drafts)));
}
function saveDrafts() {
  mainComposer?.saveDraft();
  threadComposer?.saveDraft();
  clearTimeout(draftsTimer);
  draftsTimer = setTimeout(persistDrafts, 500);
}
window.addEventListener("beforeunload", saveDrafts);
// Application exit: drafts + up-to-date sync cache (exact resume on the next start)
window.desktop?.onFlush(async () => {
  saveDrafts();
  await persistDrafts();
  await saveRoomIndex();
  await Promise.all(accounts.map((a) => a.client?.store?.save?.(true)?.catch?.((e) => console.warn("cache", e))));
});

const POPULAR_EMOJIS = ["👍", "😂", "🙂", "😉", "❤️", "🎉", "🙏", "👏", "😅", "🔥", "✅", "👀", "😊", "🤔", "😢", "🚀"];
const COMMANDS = [
  ["me", T("action"), T("Shows an action in the third person")],
  ["shrug", T("message"), T("Adds ¯\\_(ツ)_/¯")],
  ["join", T("#room"), T("Join a room")],
  ["leave", "", T("Leave this room")],
  ["topic", T("topic"), T("Edit topic")],
  ["invite", T("@user"), T("Invite a user")],
  ["kick", T("@user"), T("Remove a user")],
  ["msg", T("@user"), T("Open a direct message")],
  ["nick", T("name"), T("Change your display name")],
  ["status", T("message"), T("Set your status message")],
];

class Composer {
  /** User of the account that owns the room (several accounts: not necessarily the active one). */
  get me() { return roomClient(this.room).getUserId(); }
  constructor({ room, threadId = null, host }) {
    this.room = room;
    this.roomId = room.roomId;
    this.threadId = threadId;
    this.key = this.roomId + (threadId ? "|" + threadId : "");
    this.reply = null;
    this.edit = null;
    this.mentions = new Map();
    this.typingTimer = null;
    this.host = host;
    this.build();
  }
  build() {
    const room = this.room;
    const wrap = el("div", { class: "composer-wrap" });
    this.wrap = wrap;
    if (!this.threadId) { this.typingEl = el("div", { class: "typing" }); wrap.append(this.typingEl); }
    else wrap.append(el("div", { style: { height: "8px" } }));
    if (room.getMyMembership() === "invite") {
      const inviter = room.getMember(this.me)?.events.member?.getSender();
      wrap.append(el("div", { class: "join-bar" }, el("span", {}, T("{0} to join this conversation.", inviter ? (room.getMember(inviter)?.name || inviter) + T(" invited you") : T("You have been invited"))),
        el("button", { class: "btn secondary", onclick: async () => { try { await roomClient(this.room).leave(this.roomId); goHome(); } catch (e) { toast(e.message, true); } } }, T("Decline")),
        el("button", { class: "btn primary", onclick: async (e) => { e.currentTarget.disabled = true; try { await roomClient(this.room).joinRoom(this.roomId); } catch (err) { toast(err.data?.error || err.message, true); e.currentTarget.disabled = false; } } }, T("Join"))));
      this.host.replaceChildren(wrap);
      return;
    }
    if (!room.currentState.maySendMessage(this.me)) {
      wrap.append(el("div", { class: "join-bar" }, el("span", {}, T("This room is read-only."))));
      this.host.replaceChildren(wrap);
      return;
    }
    this.box = el("div", { class: "composer" });
    this.topEl = el("div");
    this.ta = el("textarea", { rows: 1, placeholder: this.threadId ? T("Reply in thread") : T("Message {0}{1}", isDM(room) ? "@" : "#", roomName(room)), spellcheck: "true" });
    this.sendBtn = el("button", { class: "send", title: T("Send"), html: icon("send", 18), onclick: () => this.send() });
    this.schedBtn = el("button", { class: "cb sched", title: T("Schedule send"), "aria-label": T("Schedule send"), html: icon("clock", 18),
      onmousedown: (e) => e.preventDefault(), onclick: (e) => this.scheduleMenu(e.currentTarget) });
    const fmt = (iconName, title, fn, opt = false) => el("button", { class: "cb" + (opt ? " opt" : ""), title, html: icon(iconName, 18), onmousedown: (e) => e.preventDefault(), onclick: fn });
    const tb = el("div", { class: "c-toolbar" },
      fmt("emoji", T("Emoji"), (e) => openEmojiPicker(e.currentTarget, (em) => this.insert(em))),
      el("span", { class: "sep" }),
      fmt("bold", T("Bold ({0}+B)", MOD), () => this.wrapSel("*", "*")),
      fmt("italic", T("Italic ({0}+I)", MOD), () => this.wrapSel("_", "_")),
      fmt("strike", T("Strikethrough"), () => this.wrapSel("~", "~"), true),
      fmt("code", T("Inline code"), () => this.wrapSel("`", "`")),
      fmt("multiline", T("Code block"), () => this.wrapSel("```\n", "\n```", true)),
      fmt("list-bullets", T("Bulleted list"), () => this.prefixLines(() => "- "), true),
      fmt("list-numbers", T("Numbered list"), () => this.prefixLines((i) => `${i + 1}. `), true),
      fmt("link", T("Link"), () => this.linkPrompt(), true),
      el("span", { class: "sep" }),
      fmt("gif", "GIF", (e) => openGifPicker(e.currentTarget, this.roomId, this.threadId)),
      fmt("poll", T("Poll"), () => pollModal(this.roomId, this.threadId)),
      fmt("mic", T("Record a voice message"), () => this.recordVoice()),
      fmt("clip", T("Attach a file"), () => this.fileInput.click()),
      el("span", { class: "grow" }),
      this.threadId ? null : this.schedBtn,
      this.sendBtn);
    this.fileInput = el("input", { type: "file", multiple: true, hidden: true, onchange: (e) => { uploadFiles([...e.target.files], this.roomId, this.threadId); e.target.value = ""; } });
    this.box.append(this.topEl, this.ta, tb, this.fileInput);
    this.hint = el("span", { class: "composer-hint" });
    wrap.append(this.box, el("div", { class: "composer-foot" }, this.hint, this.threadId ? null : identityChip(room)));
    this.host.replaceChildren(wrap);
    this.ta.value = drafts[this.key] || "";
    this.autoGrow();
    this.ta.addEventListener("input", () => this.onInput());
    this.ta.addEventListener("keydown", (e) => this.onKey(e));
    this.ta.addEventListener("paste", (e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); uploadFiles(files, this.roomId, this.threadId); } });
    this.ta.addEventListener("blur", () => setTimeout(() => { if ($("#popover").dataset.owner === this.key) $("#popover").classList.add("hidden"); }, 150));
    this.updateSend();
    this.renderTyping();
  }
  focus() { this.ta?.focus(); }
  saveDraft() {
    if (!this.ta) return;
    const v = this.ta.value, had = !!drafts[this.key];
    if (v && !this.edit) drafts[this.key] = v; else delete drafts[this.key];
    if (had !== !!drafts[this.key]) scheduleRoomList();
  }
  autoGrow() { this.ta.style.height = "auto"; this.ta.style.height = Math.min(this.ta.scrollHeight, 240) + "px"; }
  updateSend() { this.sendBtn.classList.toggle("ready", !!this.ta.value.trim()); }
  /** Schedules the typed message. */
  scheduleMenu(anchor) {
    const text = this.ta.value.trim();
    if (!text) return toast(T("Write the message to schedule first."));
    if (this.edit || (text.startsWith("/") && !text.startsWith("//"))) return toast(T("Edits and commands cannot be scheduled."), true);
    const go = (at) => { if (at) this.send(at); };
    menuAt(anchor, [{ title: T("Schedule send") }, ...messagePresets().map((p) => ({ icon: "clock", label: `${p.label} (${whenLabel(p.at)})`, action: () => go(p.at) })),
      { icon: "edit", label: T("Date and time…"), action: () => pickDateTime(T("Schedule send")).then(go) }], { above: true, alignRight: true });
  }
  renderTyping() {
    if (!this.typingEl) return;
    const names = this.room.getMembers().filter((m) => m.typing && m.userId !== this.me).map((m) => m.name);
    this.typingEl.innerHTML = !names.length ? "" : names.length === 1 ? T("<b>{0}</b> is typing…", esc(names[0])) :
      names.length < 4 ? T("<b>{0}</b> are typing…", names.map(esc).join(", ")) : T("Several people are typing…");
  }
  insert(text) {
    const s = this.ta.selectionStart, e = this.ta.selectionEnd;
    this.ta.setRangeText(text, s, e, "end");
    this.ta.focus();
    this.onInput();
  }
  wrapSel(a, b, block = false) {
    const t = this.ta, s = t.selectionStart, e = t.selectionEnd;
    const sel = t.value.slice(s, e);
    let pre = a;
    if (block && s > 0 && t.value[s - 1] !== "\n") pre = "\n" + a;
    t.setRangeText(pre + sel + b, s, e, "select");
    t.selectionStart = s + pre.length;
    t.selectionEnd = s + pre.length + sel.length;
    t.focus();
    this.onInput();
  }
  prefixLines(fn) {
    const t = this.ta;
    const s = t.value.lastIndexOf("\n", t.selectionStart - 1) + 1;
    let e = t.value.indexOf("\n", t.selectionEnd); if (e < 0) e = t.value.length;
    const lines = t.value.slice(s, e).split("\n").map((l, i) => fn(i) + l);
    t.setRangeText(lines.join("\n"), s, e, "end");
    t.focus();
    this.onInput();
  }
  async linkPrompt() {
    const t = this.ta, s = t.selectionStart, e = t.selectionEnd;
    const text = el("input", { value: t.value.slice(s, e), placeholder: T("Link text") });
    const url = el("input", { placeholder: T("https://") });
    const ok = await modal(T("Add a link"), [el("label", {}, T("Text"), text), el("label", {}, T("URL"), url)], [[T("Cancel"), "secondary", false], [T("Add"), "primary", true]]);
    if (!ok || !url.value.trim()) return;
    let u = url.value.trim(); if (!/^https?:\/\//.test(u)) u = "https://" + u;
    t.setRangeText(`[${text.value || u}](${u})`, s, e, "end");
    t.focus(); this.onInput();
  }
  setReply(ev) {
    this.cancelEdit(false);
    this.reply = ev;
    this.topEl.replaceChildren(el("div", { class: "c-reply" }, el("div", {}, el("b", {}, ev.sender?.name || ev.getSender()), " ", eventPreviewText(ev)),
      el("button", { title: T("Cancel quote"), html: icon("close", 16), onclick: () => this.cancelReply() })));
    this.focus();
  }
  cancelReply() { this.reply = null; this.topEl.replaceChildren(); }
  setEdit(ev, keepDraft = false) {
    this.cancelReply();
    if (!keepDraft || !this.edit) this.savedDraft = this.ta.value;     // draft put back when editing ends
    this.edit = ev;
    this.topEl.replaceChildren(el("div", { class: "c-edit" }, T("Editing message — Esc to cancel, Enter to save")));
    this.box.style.borderColor = "var(--warning)";
    this.ta.value = this.editText = stripPlainReplyFallback(ev.getContent().body || "");
    // mentions of the message (links to users): kept when it is sent again
    this.mentions.clear();
    for (const [name, id] of mentionsOf(ev.getContent())) this.mentions.set(name, id);
    this.autoGrow(); this.updateSend(); this.focus();
  }
  cancelEdit(restore = true) {
    if (!this.edit) return;
    this.edit = null;
    this.topEl.replaceChildren();
    this.box.style.borderColor = "";
    if (restore) { this.ta.value = this.savedDraft || ""; this.autoGrow(); this.updateSend(); }
  }
  onInput() {
    this.autoGrow();
    this.updateSend();
    this.autocomplete();
    const v = this.ta.value;
    if (insideOpenFence(v.slice(0, this.ta.selectionStart))) this.hint.textContent = T("Code block: Shift+Enter for a new line; Enter sends (the block is closed automatically)");
    // (rough limit on the length first: the size is only counted for long texts)
    else if (v.length > 10000 && isTextTooLarge(v, this.room.hasEncryptionStateEvent())) this.hint.textContent = T("Too long for one message: pticha will offer to send it as a text file (.txt).");
    else if (this.roomMentionDenied(v)) this.hint.replaceChildren(T("You are not allowed to notify the whole room here: @room, @all and @here will not notify anyone."), " ",
      el("button", { type: "button", class: "btn-link", onmousedown: (e) => e.preventDefault(), onclick: () => roomNotifyDiagnostic(this.room, this.me) }, T("Why?")));
    else this.hint.textContent = "";
    if (this.threadId || !v) return;
    if (!this.typingTimer) roomClient(this.room).sendTyping(this.roomId, true, 6000).catch(() => {});
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => { roomClient(this.room).sendTyping(this.roomId, false, 0).catch(() => {}); this.typingTimer = null; }, 4000);
  }
  onKey(e) {
    const pop = $("#popover");
    if (!pop.classList.contains("hidden") && pop.dataset.owner === this.key) {
      const items = $$("button", pop);
      let i = items.findIndex((b) => b.classList.contains("sel"));
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        items[i]?.classList.remove("sel");
        i = (i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        items[i]?.classList.add("sel");
        items[i]?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "Tab" && items.length) { e.preventDefault(); (items[i] || items[0]).click(); return; }
      if (e.key === "Enter" && i >= 0) { e.preventDefault(); items[i].click(); return; }
      if (e.key === "Enter") pop.classList.add("hidden");
      if (e.key === "Escape") { pop.classList.add("hidden"); e.stopPropagation(); return; }
    }
    if (isMod(e) && e.key.toLowerCase() === "b") { e.preventDefault(); return this.wrapSel("*", "*"); }
    if (isMod(e) && e.key.toLowerCase() === "i") { e.preventDefault(); return this.wrapSel("_", "_"); }
    if (e.key === "Enter" && !e.isComposing) {
      const mod = e.shiftKey || e.ctrlKey || e.altKey || e.metaKey;
      const sending = prefs.sendOnEnter ? !mod : (e.ctrlKey || e.metaKey);
      // Enter always sends, even inside a code block (closed automatically on send)
      if (sending) { e.preventDefault(); this.send(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); this.insert("\n"); }
      return;
    }
    if (e.key === "Escape" && !e.shiftKey) {
      if (this.edit) { e.preventDefault(); this.cancelEdit(); }
      else if (this.reply) this.cancelReply();
      else if (!this.ta.value && !this.threadId) markRead(this.room, true);   // empty composer: room marked as read
      return;
    }
    if (e.key === "ArrowUp" && !this.ta.value) {
      const mine = this.ownEditable();
      if (mine.length) { e.preventDefault(); this.setEdit(mine.at(-1)); }
      return;
    }
    // Editing, text not changed: ↑ / ↓ go to my previous / next message (↓ after the last one stops editing)
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && this.edit && this.ta.value === this.editText && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const caret = this.ta.selectionStart;
      if (e.key === "ArrowUp" ? this.ta.value.slice(0, caret).includes("\n") : this.ta.value.slice(caret).includes("\n")) return;   // moving between lines
      const mine = this.ownEditable();
      const i = mine.findIndex((ev) => ev.getId() === this.editedOriginal().getId());
      if (i < 0) return;
      e.preventDefault();
      if (e.key === "ArrowUp") { if (i > 0) this.setEdit(mine[i - 1], true); }
      else if (i < mine.length - 1) this.setEdit(mine[i + 1], true);
      else this.cancelEdit();
    }
  }
  /** My messages that can be edited here, oldest first (confirmed ones and those still being sent). */
  ownEditable() {
    const evs = [...(this.threadId ? (this.room.getThread(this.threadId)?.events || []) : this.room.getLiveTimeline().getEvents()),
      ...this.room.getPendingEvents().filter((ev) => (this.threadId ? ev.threadRootId === this.threadId : !ev.threadRootId))];
    // (an edit is itself an m.room.message event: it must be skipped, the original message is the one edited)
    return evs.filter((ev) => ev.getSender() === this.me && ev.getType() === "m.room.message" && !ev.isRedacted()
      && !ev.isRelation("m.replace") && ev.status !== "not_sent" && ["m.text", "m.emote"].includes(ev.getContent().msgtype));
  }
  autocomplete() {
    const pos = this.ta.selectionStart;
    let preselect = true;
    const before = this.ta.value.slice(0, pos);
    const pop = $("#popover");
    const hide = () => { if (pop.dataset.owner === this.key) pop.classList.add("hidden"); };
    let m, items = [];
    if ((m = before.match(/(^|\s)@([^\s@]*)$/))) {
      const q = m[2].toLowerCase();
      const special = [["all", T("Notify the whole room")], ["here", T("Notify members who are present")]].filter(([k]) => k.startsWith(q));
      const members = this.room.getJoinedMembers().filter((mb) => mb.userId !== this.me && (mb.name.toLowerCase().includes(q) || mb.userId.toLowerCase().includes(q))).slice(0, 8);
      items = members.map((mb) => [el("span", { style: { display: "flex", gap: "8px", alignItems: "center", minWidth: 0 } }, userAvatar(mb.userId, 20, this.room), el("b", {}, mb.name), el("small", { style: { color: "var(--text-muted)" } }, mb.userId)),
        () => { this.replaceToken(pos, m[2].length + 1, "@" + mb.name + " "); this.mentions.set("@" + mb.name, mb.userId); }]);
      if (notifyRights(this.room, this.me).allowed) items.push(...special.map(([k, d]) => [el("span", {}, el("b", {}, "@" + k), " ", el("small", { style: { color: "var(--text-muted)" } }, d)), () => this.replaceToken(pos, m[2].length + 1, "@" + k + " ")]));
    } else if ((m = before.match(/(^|\s):([a-z0-9_+-]*)$/i))) {
      // Emoji list as soon as ":" is typed (recent then common), filtered while typing
      const q = m[2].toLowerCase();
      const byEmoji = new Map(EMOJIS.map(([em, kw]) => [em, kw]));
      let list;
      if (!q) {
        const recent = JSON.parse(localStorage.getItem("pticha.recentEmojis") || "[]").filter((e) => byEmoji.has(e));
        list = [...new Set([...recent, ...POPULAR_EMOJIS])].slice(0, 10).map((em) => [em, byEmoji.get(em) || ""]);
      } else {
        list = searchEmojis(q).slice(0, 10);
      }
      // Without a typed letter, Enter always sends the message (e.g. "Here is the list:"); same after an emoticon
      // (":D", ":P"…: Enter sends it, it becomes an emoji), the list stays available with the mouse
      preselect = q.length > 0 && !(prefs.emoticons && EMOTICONS[":" + m[2]]);
      items = list.map(([em, kw]) => [el("span", { class: "ac-emoji" }, el("span", { class: "ac-em" }, em), el("small", {}, ":" + kw.split(" ")[0] + ":")), () => this.replaceToken(pos, m[2].length + 1, em + " ")]);
    } else if ((m = before.match(/(^|\s)#([^\s#]{1,})$/))) {
      const q = m[2].toLowerCase();
      items = roomClient(this.room).getVisibleRooms().filter((r) => r.getMyMembership() === "join" && !isDM(r) && r.getCanonicalAlias() && (roomName(r).toLowerCase().includes(q) || r.getCanonicalAlias().toLowerCase().includes(q))).slice(0, 8)
        .map((r) => [el("span", { style: { display: "flex", gap: "8px", alignItems: "center" } }, roomAvatar(r, 20), el("b", {}, roomName(r)), el("small", { style: { color: "var(--text-muted)" } }, r.getCanonicalAlias())), () => this.replaceToken(pos, m[2].length + 1, r.getCanonicalAlias() + " ")]);
    } else if ((m = before.match(/^\/(\w*)$/))) {
      const q = m[1].toLowerCase();
      items = COMMANDS.filter(([c]) => c.startsWith(q)).map(([c, arg, d]) => [el("span", {}, el("b", {}, "/" + c), " ", el("small", { style: { color: "var(--text-muted)" } }, arg + " — " + d)), () => this.replaceToken(pos, m[1].length + 1, "/" + c + " ")]);
    }
    if (!items.length) return hide();
    pop.innerHTML = "";
    pop.dataset.owner = this.key;
    pop.className = "popover ctxmenu";
    items.forEach(([label, fn], i) => pop.append(el("button", { class: i === 0 && preselect ? "sel" : "", onmousedown: (e) => e.preventDefault(), onclick: () => { fn(); pop.classList.add("hidden"); this.ta.focus(); this.onInput(); } }, label)));
    pop.classList.remove("hidden");
    const r = this.box.getBoundingClientRect();
    pop.style.left = r.left + "px";
    pop.style.width = Math.min(r.width, 480) + "px";
    pop.style.top = Math.max(8, r.top - pop.offsetHeight - 6) + "px";
  }
  replaceToken(pos, len, text) {
    this.ta.setRangeText(text, pos - len, pos, "end");
  }
  /** The text mentions the whole room, but this user may not notify it (the server would ignore it silently). */
  roomMentionDenied(text) {
    return prepareOutgoing(text, new Map()).roomMention && !notifyRights(this.room, this.me).allowed;
  }
  /** The message being edited: always the original message (an edit of an edit is not valid in Matrix). */
  editedOriginal() {
    const ev = this.edit;
    return ev?.isRelation("m.replace") ? this.room.findEventById(ev.getRelation().event_id) || ev : ev;
  }
  async send(scheduleAt = null) {
    const original = this.ta.value;
    let text = closeOpenFence(original.trim());
    if (!text) {
      // editing a message and sending it empty = deleting it (after confirmation; otherwise editing goes on)
      if (this.edit && !scheduleAt && await confirmDeleteMessage(this.editedOriginal())) this.cancelEdit(true);
      return;
    }
    const roomId = this.roomId, threadId = this.threadId;
    this.ta.value = "";
    this.autoGrow(); this.updateSend(); this.hint.textContent = "";
    delete drafts[this.key];
    clearTimeout(this.typingTimer); this.typingTimer = null;
    if (!threadId) roomClient(this.room).sendTyping(roomId, false, 0).catch(() => {});
    if (text.startsWith("/") && !text.startsWith("//") && !this.edit) {
      const [cmd, ...rest] = text.slice(1).split(" ");
      const arg = rest.join(" ").trim();
      const uid = (x) => normalizeUserId(x, roomClient(this.room).getDomain());
      try {
        switch (cmd) {
          case "me": await roomClient(this.room).sendMessage(roomId, threadId, { msgtype: "m.emote", body: arg }); return;
          case "shrug": text = (arg + " ¯\\_(ツ)_/¯").trim(); break;
          case "join": return joinAndOpen(arg);
          case "leave": return leaveRoom(this.room);
          case "topic": await roomClient(this.room).setRoomTopic(roomId, arg); return;
          case "nick": await roomClient(this.room).setDisplayName(arg); return;
          case "invite": await roomClient(this.room).invite(roomId, uid(arg)); toast(T("Invitation sent"), "ok"); return;
          case "kick": await roomClient(this.room).kick(roomId, uid(arg)); return;
          case "msg": return startDM([uid(arg)]);
          case "status": localStorage.setItem("pticha.statusMsg", arg.slice(0, 100)); localStorage.removeItem("pticha.statusUntil"); return setPresence(localStorage.getItem("pticha.presence") || "online");
          default: toast(T("Unknown command: /{0}", cmd), true); this.ta.value = text; this.autoGrow(); return;
        }
      } catch (e) { return toast(e.data?.error || e.message, true); }
    }
    if (text.startsWith("//")) text = text.slice(1);
    // :code: → emoji; @all / @here → @room
    const prepared = prepareOutgoing(text, SHORTCODES, { emoticons: prefs.emoticons });
    text = prepared.text;
    const roomMention = prepared.roomMention;
    if (roomMention && this.roomMentionDenied(text)) toast(T("Message sent, but only moderators can notify the whole room here. A room administrator can change this in Edit room."));
    const userIds = [];
    for (const [name, id] of this.mentions) if (text.includes(name)) userIds.push(id);
    const mentionMap = new Map([...this.mentions].filter(([n]) => text.includes(n)));
    this.mentions.clear();
    const content = { msgtype: "m.text", body: text, "m.mentions": {} };
    if (userIds.length) content["m.mentions"].user_ids = userIds;
    if (roomMention) content["m.mentions"].room = true;
    const html = toHtml(text, mentionMap);
    if (isFormatted(text, html)) { content.format = "org.matrix.custom.html"; content.formatted_body = html; }
    // larger than a Matrix event can be (counted as if encrypted first: the room is only asked when it matters)
    if (estimatedEventBytes(content, true) > MAX_EVENT_BYTES) {
      const bytes = estimatedEventBytes(content, await isRoomEncrypted(roomId, roomClient(this.room)));
      if (bytes > MAX_EVENT_BYTES) {
        if (this.edit || scheduleAt) {
          toast(this.edit ? T("This text is too long for a message: an edit cannot be sent as a file.")
            : T("This text is too long for a message, so it cannot be scheduled. Send it now: pticha will offer to send it as a text file (.txt)."), true);
          return this.restoreText(original);
        }
        return this.offerAsFile(text, original, { roomId, threadId, bytes });
      }
    }
    try {
      if (this.edit) {
        // an edit always targets the original message (an edit of an edit is not valid in Matrix)
        const orig = this.editedOriginal();
        this.cancelEdit(false);
        this.ta.value = this.savedDraft || ""; this.autoGrow(); this.updateSend();
        // message still being sent: wait for its final ID (otherwise the edit cannot target it)
        for (let i = 0; i < 150 && orig.getId()?.startsWith("~") && orig.status !== "not_sent"; i++) await new Promise((r) => setTimeout(r, 100));
        if (orig.getId()?.startsWith("~")) throw new Error(T("The original message could not be sent; it cannot be edited."));
        const newContent = { ...content };
        await roomClient(this.room).sendMessage(roomId, threadId, {
          ...content, body: "* " + content.body,
          ...(content.formatted_body ? { formatted_body: "* " + content.formatted_body } : {}),
          "m.new_content": newContent, "m.relates_to": { rel_type: "m.replace", event_id: orig.getId() },
        });
        return;
      }
      if (this.reply) {
        content["m.relates_to"] = { "m.in_reply_to": { event_id: this.reply.getId() } };
        if (this.reply.getSender() !== this.me) content["m.mentions"].user_ids = [...new Set([...(content["m.mentions"].user_ids || []), this.reply.getSender()])];
        this.cancelReply();
      }
      if (scheduleAt) {
        await addScheduled({ kind: "message", accId: accOf(this.room)?.rec.id, roomId, threadId: threadId || null, at: scheduleAt, content });
        toast(T("Message scheduled for {0}", whenLabel(scheduleAt)), "ok");
        return;
      }
      await roomClient(this.room).sendMessage(roomId, threadId, content);
    } catch (e) {
      console.error(e);
      toast(e.data?.error || e.message, true);
    }
  }
  /** Puts back a text that was not sent (unless the user has typed something else meanwhile). */
  restoreText(original) {
    if (this.ta.value.trim()) return;
    this.ta.value = original;
    this.autoGrow(); this.updateSend(); this.saveDraft();
    this.focus();
  }
  /**
   * Message too long for Matrix: offers to send it as a text file (.txt) instead, in the same thread and as a reply
   * to the same message; the text comes back into the field when the user declines or the sending fails.
   */
  async offerAsFile(text, original, { roomId, threadId, bytes }) {
    const ok = await confirmModal(T("Message too long"),
      T("This message ({0}) is larger than what a Matrix message can hold. Send it as a text file (.txt) instead?", fmtSize(bytes)),
      T("Send as a .txt file"));
    if (!ok) return this.restoreText(original);
    const reply = this.reply;
    const file = new File([text], longMessageFileName(), { type: "text/plain" });
    const sent = await uploadFiles([file], roomId, threadId, { client: roomClient(this.room), replyTo: reply?.getId() });
    if (!sent) return this.restoreText(original);
    if (reply && this.reply === reply) this.cancelReply();
  }
  destroy() { this.saveDraft(); clearTimeout(this.typingTimer); this.voice?.cancel(); }

  /** Voice message: recording bar above the text field (Stop → listen, then Send or Delete). */
  async recordVoice() {
    if (this.voice) return;
    if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return toast(T("Voice messages are not available here."), true);
    await window.desktop?.armMicrophone?.();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return toast(T("Microphone unavailable: {0}", e.message || e.name), true); }
    const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [], started = Date.now();
    rec.addEventListener("dataavailable", (e) => { if (e.data.size) chunks.push(e.data); });
    const stopped = new Promise((r) => rec.addEventListener("stop", r, { once: true }));
    const release = () => stream.getTracks().forEach((t) => t.stop());
    const bar = el("div", { class: "voice-bar", role: "group", "aria-label": T("Voice message") });
    const time = el("span", { class: "vb-time", "aria-live": "off" }, "0:00");
    const done = () => { clearInterval(timer); bar.remove(); this.voice = null; this.ta.disabled = false; this.focus(); };
    const timer = setInterval(() => {
      const ms = Date.now() - started;
      time.textContent = formatDuration(ms);
      if (ms >= MAX_VOICE_MS && rec.state === "recording") stop();
    }, 250);
    const stop = async () => {
      if (rec.state === "recording") rec.stop();
      await stopped;
      clearInterval(timer);
      release();
      const blob = new Blob(chunks, { type: (rec.mimeType || mime || "audio/webm").split(";")[0] });
      const url = URL.createObjectURL(blob);
      const player = el("audio", { controls: true, src: url });
      const sendBtn = el("button", { class: "btn small primary", onclick: async () => {
        sendBtn.disabled = true;
        try { await this.sendVoice(blob); URL.revokeObjectURL(url); done(); }
        catch (e) { sendBtn.disabled = false; toast(T("Failed to send {0}: {1}", T("Voice message"), e.data?.error || e.message), true); }
      } }, T("Send"));
      bar.replaceChildren(player, el("span", { class: "grow" }),
        el("button", { class: "btn small secondary", onclick: () => { URL.revokeObjectURL(url); done(); } }, T("Delete")), sendBtn);
      sendBtn.focus();
    };
    const cancel = () => { if (rec.state === "recording") rec.stop(); release(); done(); };
    const stopBtn = el("button", { class: "btn small primary", onclick: stop }, T("Stop"));
    bar.append(el("span", { class: "vb-dot", "aria-hidden": "true" }), el("span", {}, T("Recording…")), time, el("span", { class: "grow" }),
      el("button", { class: "btn small secondary", onclick: cancel }, T("Cancel")), stopBtn);
    this.voice = { cancel };
    this.ta.disabled = true;
    this.box.insertBefore(bar, this.ta);
    rec.start(1000);
    stopBtn.focus();
  }

  /** Sends a recording: duration and waveform read from the sound, file encrypted in an encrypted room. */
  async sendVoice(blob) {
    let duration = 0, wave = new Array(100).fill(0);
    try {
      const ctx = new AudioContext();
      const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
      duration = Math.round(audio.duration * 1000);
      wave = waveform(audio.getChannelData(0));
      ctx.close();
    } catch {}
    const encrypted = await isRoomEncrypted(this.roomId);
    const name = voiceFileName(blob.type, T("Voice message"));
    const upload = await uploadOne(blob, name, blob.type, encrypted);
    await roomClient(this.room).sendMessage(this.roomId, this.threadId || null, voiceContent({ upload, mime: blob.type, size: blob.size, duration, wave, body: name }));
  }
}

// ======================================================================
//  Polls (standard Matrix format, compatible with Element)
// ======================================================================
/** Poll card in the conversation: choices, results, closing. Updated in place. */
function pollCard(ev, room) {
  const poll = parsePoll(ev.getContent());
  const box = el("div", { class: "poll", role: "group", "aria-label": T("Poll") });
  if (!poll) { box.textContent = T("Unreadable poll"); return box; }
  const c = roomClient(room), mine = myId(room), pollId = ev.getId();
  let res = { counts: {}, voters: 0, mine: [] }, ended = false, selected = new Set(), sending = false;
  const send = async (type, content) => {
    sending = true; render();
    try { await c.sendEvent(room.roomId, ev.threadRootId && ev.threadRootId !== pollId ? ev.threadRootId : null, type, content); }
    catch (e) { toast(e.data?.error || e.message, true); }
    sending = false; refresh();
  };
  const vote = (ids) => send("m.poll.response", buildResponse(pollId, ids));
  function render() {
    const showResults = poll.disclosed || ended;
    const total = Math.max(1, res.voters);
    const list = el("div", { class: "poll-answers", role: poll.max > 1 ? "group" : "radiogroup" }, ...poll.answers.map((a) => {
      const chosen = (selected.size ? selected : new Set(res.mine)).has(a.id);
      const n = res.counts[a.id] || 0;
      return el("button", { class: "poll-answer" + (chosen ? " chosen" : ""), role: poll.max > 1 ? "checkbox" : "radio", "aria-checked": String(chosen),
        disabled: ended || sending, onclick: () => {
          if (poll.max === 1) return vote([a.id]);
          if (!selected.size) selected = new Set(res.mine);
          selected.has(a.id) ? selected.delete(a.id) : selected.size < poll.max && selected.add(a.id);
          render();
        } },
        el("span", { class: "poll-check" }), el("span", { class: "poll-text" }, a.text),
        showResults ? el("span", { class: "poll-count" }, `${n} · ${Math.round((n * 100) / total)} %`) : null,
        showResults ? el("span", { class: "poll-bar", style: { width: `${Math.round((n * 100) / total)}%` } }) : null);
    }));
    const foot = el("div", { class: "poll-foot" },
      el("span", {}, ended ? tp(res.voters, "Poll closed · {0} vote", "Poll closed · {0} votes") : poll.disclosed ? tp(res.voters, "{0} vote", "{0} votes") : T("Results visible when the poll closes")),
      poll.max > 1 && !ended && selected.size ? el("button", { class: "btn primary small", disabled: sending, onclick: () => { const ids = [...selected]; selected = new Set(); vote(ids); } }, T("Vote")) : null,
      !ended && ev.getSender() === mine ? el("button", { class: "btn secondary small", disabled: sending, onclick: async () => {
        if (await confirmModal(T("Close the poll"), T("Nobody will be able to vote any more; the results will be visible to everyone."), T("Close poll"))) send("m.poll.end", buildEnd(pollId));
      } }, T("Close the poll")) : null);
    box.replaceChildren(el("div", { class: "poll-q" }, el("span", { class: "poll-tag" }, T("Poll")), poll.question),
      poll.max > 1 ? el("small", { class: "muted" }, T("Up to {0} choices", poll.max)) : null, list, foot);
  }
  async function refresh() {
    const m = room.polls?.get(pollId);
    let rel = null;
    try { rel = m ? await m.getResponses() : null; } catch {}
    ended = !!m?.isEnded;
    const endTs = ended ? (room.findEventById(m.endEventId)?.getTs() ?? Infinity) : Infinity;
    const responses = (rel?.getRelations?.() || []).map((r) => ({ sender: r.getSender(), ts: r.getTs(), answers: responseAnswers(r.getContent()) }));
    res = tally(poll, responses, { endTs, me: mine });
    render();
  }
  const watch = (m) => { m.on(sdk.PollEvent.Responses, refresh); m.on(sdk.PollEvent.End, refresh); m.on(sdk.PollEvent.Update, refresh); refresh(); };
  const model = room.polls?.get(pollId);
  if (model) watch(model);
  else {
    const onNew = (m) => { if (m.pollId === pollId) { room.off(sdk.PollEvent.New, onNew); watch(m); } };
    room.on(sdk.PollEvent.New, onNew);
  }
  render();
  return box;
}
/** Poll creation (question, 2 to 20 answers, results visible or on closing, multiple choices). */
function pollModal(roomId, threadId) {
  const room = client.getRoom(roomId);
  const q = el("input", { maxlength: "340", placeholder: T("Which date for the meeting?"), "aria-label": T("Question") });
  const list = el("div", { class: "poll-edit" });
  const addAnswer = (v = "") => {
    if (list.children.length >= MAX_ANSWERS) return;
    const inp = el("input", { maxlength: "340", value: v, placeholder: T("Answer {0}", list.children.length + 1), "aria-label": T("Answer {0}", list.children.length + 1) });
    list.append(el("div", { class: "poll-edit-row" }, inp, el("button", { type: "button", class: "tb-btn", title: T("Remove"), html: icon("close", 16),
      onclick: (e) => { if (list.children.length > 2) e.currentTarget.parentElement.remove(); } })));
  };
  addAnswer(); addAnswer();
  const disclosed = el("select", { "aria-label": T("Results") }, el("option", { value: "1" }, T("Results visible during voting")), el("option", { value: "0" }, T("Results visible when the poll closes")));
  const multiple = el("input", { type: "checkbox", "aria-label": T("Multiple choices allowed") });
  return modal(T("New poll"), [el("label", {}, T("Question"), q), el("label", {}, T("Answers")), list,
    el("button", { type: "button", class: "btn-link", onclick: () => addAnswer() }, T("+ Add an answer")),
    el("label", {}, T("Results"), disclosed), el("label", { class: "qh-row" }, multiple, T(" Multiple choices allowed"))],
  [[T("Cancel"), "secondary", null], [T("Post"), "primary", async () => {
    let content;
    try { content = buildPoll(q.value, [...list.querySelectorAll("input")].map((i) => i.value), { disclosed: disclosed.value === "1", multiple: multiple.checked }, () => crypto.randomUUID()); }
    catch (e) { toast(e.message, true); return KEEP; }
    try { await roomClient(room).sendEvent(roomId, threadId || null, "m.poll.start", content); return true; }
    catch (e) { toast(e.data?.error || e.message, true); return KEEP; }
  }]]);
}

/** "You are writing as …" (several accounts); menu to switch identity when the room is shared. */
function identityChip(room) {
  if (!multi()) return null;
  const acc = accOf(room);
  if (!acc) return null;
  const others = accounts.filter((a) => a !== acc && a.client.getRoom(room.roomId)?.getMyMembership() === "join");
  const u = acc.client.getUser(acc.me);
  const chip = el("button", { type: "button", class: "id-chip" + (others.length ? " switch" : ""), style: { "--acc": acc.rec.color }, title: others.length ? T("Switch identity for this room") : acc.me },
    avatarEl(acc.me, u?.displayName || acc.me, u?.avatarUrl, 16), el("span", {}, T("As "), el("b", {}, acc.me)), others.length ? el("span", { html: icon("chevron-down", 14) }) : null);
  if (others.length) chip.addEventListener("click", (e) => menuAt(e.currentTarget, [
    { title: T("Write as") },
    ...[acc, ...others].map((a) => ({ prefix: el("span", { class: "acc-dot", style: { background: a.rec.color } }), label: `${a.me} (${accLabel(a)})`, checked: a === acc, action: () => openRoom(room.roomId, false, a.rec.id) })),
  ], { above: true }));
  return chip;
}

function mountMainComposer(room) {
  if (mainComposer && mainComposer.room === room && mainComposer.membership === room.getMyMembership()) return;
  mainComposer?.destroy();
  mainComposer = new Composer({ room, host: $("#composer-area") });
  mainComposer.membership = room.getMyMembership();
  mainComposer.focus();
}

// Drag and drop
let dragDepth = 0;
$("#room").addEventListener("dragenter", (e) => { if (![...e.dataTransfer.types].includes("Files")) return; dragDepth++; if (!$(".drop-zone")) $(".room-main").append(el("div", { class: "drop-zone" }, T("Drop files to send them"))); });
$("#room").addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $(".drop-zone")?.remove(); } });
$("#room").addEventListener("dragover", (e) => e.preventDefault());
$("#room").addEventListener("drop", (e) => {
  e.preventDefault(); dragDepth = 0; $(".drop-zone")?.remove();
  if (!e.dataTransfer.files.length || !currentRoomId) return;
  const inThread = e.target.closest("#contextbar") && threadComposer;
  uploadFiles([...e.dataTransfer.files], currentRoomId, inThread ? threadComposer.threadId : null);
});

async function isRoomEncrypted(roomId, cl = client) {
  try { return await cl.getCrypto()?.isEncryptionEnabledInRoom(roomId); }
  catch { return !!cl.getRoom(roomId)?.hasEncryptionStateEvent(); }
}

async function uploadOne(blob, name, mime, encrypted, cl = client) {
  if (encrypted) {
    const { data, info } = await encryptAttachment(await blob.arrayBuffer());
    const up = await cl.uploadContent(new Blob([data]), { type: "application/octet-stream", name, includeFilename: false });
    return { file: { ...info, url: up.content_uri, mimetype: mime } };
  }
  const up = await cl.uploadContent(blob, { type: mime, name });
  return { url: up.content_uri };
}

/**
 * Sends files to a room (thread). opts.client: account that sends (the open room's by default);
 * opts.replyTo: ID of the message the files answer. Returns the number of files sent.
 */
async function uploadFiles(files, roomId, threadId = null, opts = {}) {
  if (!roomId) return 0;
  const cl = opts.client || client;
  const encrypted = await isRoomEncrypted(roomId, cl);
  let maxSize = null, sent = 0;
  try { maxSize = (await cl.getMediaConfig())["m.upload.size"]; } catch {}
  for (const file of files) {
    if (maxSize && file.size > maxSize) { toast(T("{0} exceeds the maximum allowed size ({1}).", file.name, fmtSize(maxSize)), true); continue; }
    const t = toast(T("Sending {0}…", file.name), "", null, 600000);
    try {
      const mime = file.type || "application/octet-stream";
      const msgtype = mime.startsWith("image/") ? "m.image" : mime.startsWith("video/") ? "m.video" : mime.startsWith("audio/") ? "m.audio" : "m.file";
      const info = { mimetype: mime, size: file.size };
      if (msgtype === "m.image") {
        const s = await imageSize(file);
        if (s) Object.assign(info, s);
        if (!/gif/.test(mime)) {
          const th = await makeThumbnail(file).catch(() => null);
          if (th) {
            const r = await uploadOne(th.blob, th.mime === "image/webp" ? "thumbnail.webp" : "thumbnail.jpg", th.mime, encrypted, cl);
            info.thumbnail_info = { w: th.w, h: th.h, mimetype: th.mime, size: th.blob.size };
            if (r.file) info.thumbnail_file = r.file; else info.thumbnail_url = r.url;
          }
        }
      }
      const content = { msgtype, body: file.name, filename: file.name, info, ...(await uploadOne(file, file.name, mime, encrypted, cl)) };
      if (opts.replyTo) content["m.relates_to"] = { "m.in_reply_to": { event_id: opts.replyTo } };
      await cl.sendMessage(roomId, threadId, content);
      sent++;
    } catch (e) {
      console.error(e);
      toast(T("Failed to send {0}: {1}", file.name, e.data?.error || e.message), true);
    } finally { t.remove(); }
  }
  return sent;
}

// ======================================================================
//  Pickers: emojis, GIFs
// ======================================================================
function closePickers() { $("#emoji-picker").classList.add("hidden"); $("#gif-picker").classList.add("hidden"); }
document.addEventListener("mousedown", (e) => {
  if (!e.target.closest("#ctxmenu")) hideMenu();
  if (!e.target.closest("#emoji-picker,#gif-picker") && !e.target.closest(".cb,.m-toolbar,.reaction")) closePickers();
});
$("#lightbox").addEventListener("click", () => $("#lightbox").classList.add("hidden"));

const EMOJI_GROUP_TABS = {
  "smileys-emotion": ["😀", () => T("Smileys and emotions")], "people-body": ["👋", () => T("People and body")], "animals-nature": ["🐻", () => T("Animals and nature")],
  "food-drink": ["🍔", () => T("Food and drink")], "travel-places": ["✈️", () => T("Travel and places")], activities: ["⚽", () => T("Activities")],
  objects: ["💡", () => T("Objects")], symbols: ["🔣", () => T("Symbols")], flags: ["🏳️", () => T("Flags")],
};
function openEmojiPicker(anchor, onPick) {
  closePickers();
  const p = $("#emoji-picker");
  p.innerHTML = "";
  const grid = el("div", { class: "emoji-grid" });
  const search = el("input", { placeholder: T("Search for an emoji (smile, heart, ok…)"), "aria-label": T("Search for an emoji (smile, heart, ok…)") });
  const btn = (em, title) => el("button", { title, "aria-label": title, onclick: () => pick(em) }, em);
  const nameOf = (kw) => ":" + kw.split(" ")[0] + ":";
  // category bar: a click scrolls to the category
  const tabs = el("div", { class: "emoji-tabs", role: "toolbar", "aria-label": T("Categories") },
    EMOJI_GROUPS.map(([, key]) => { const [ic, label] = EMOJI_GROUP_TABS[key] || ["•", () => key];
      return el("button", { type: "button", title: label(), "aria-label": label(), onclick: () => { search.value = ""; fill(); grid.querySelector(`[data-group="${key}"]`)?.scrollIntoView({ block: "start" }); } }, ic); }));
  const fill = (q = "") => {
    const nodes = [];
    if (!q) {
      const recent = JSON.parse(localStorage.getItem("pticha.recentEmojis") || "[]");
      if (recent.length) nodes.push(el("div", { class: "grp" }, T("Recent")), ...recent.map((em) => btn(em, em)));
      let g = 0;
      EMOJIS.forEach(([em, kw], i) => {
        while (g < EMOJI_GROUPS.length && EMOJI_GROUPS[g][2] === i) { const key = EMOJI_GROUPS[g][1]; nodes.push(el("div", { class: "grp", "data-group": key }, (EMOJI_GROUP_TABS[key]?.[1] || (() => key))())); g++; }
        nodes.push(btn(em, nameOf(kw)));
      });
    } else {
      for (const [em, kw] of searchEmojis(q)) nodes.push(btn(em, nameOf(kw)));
      if (!nodes.length) nodes.push(el("div", { class: "grp" }, T("No results")));
    }
    grid.replaceChildren(...nodes);
    grid.scrollTop = 0;
  };
  const pick = (em) => {
    const recent = JSON.parse(localStorage.getItem("pticha.recentEmojis") || "[]").filter((x) => x !== em);
    localStorage.setItem("pticha.recentEmojis", JSON.stringify([em, ...recent].slice(0, 18)));
    p.classList.add("hidden");
    onPick(em);
  };
  search.addEventListener("input", () => fill(search.value.trim()));
  search.addEventListener("keydown", (e) => { if (e.key === "Enter") grid.querySelector("button")?.click(); });
  fill();
  p.append(search, tabs, grid);
  p.classList.remove("hidden");
  placeFloating(p, anchor, 360, 400);
  search.focus();
}

// ======================================================================
//  Shared GIF packs (Matrix MSC2545 "image packs" format)
//  - room pack          : im.ponies.room_emotes state event (state key = pack name)
//  - enabled packs      : im.ponies.emote_rooms account data { rooms: { roomId: { key: {} } } }
//  - personal GIFs      : im.ponies.user_emotes account data
//  GIFs are sent as stickers (m.sticker) and stay on the company's Matrix server.
// ======================================================================
const PACK_STATE = "im.ponies.room_emotes";
const PACK_ROOMS = "im.ponies.emote_rooms";
const PACK_USER = "im.ponies.user_emotes";
// largest content of a pack event: Matrix events are limited to 65,536 bytes, envelope included
const PACK_MAX_BYTES = 60000;

function packImages(content) {
  const out = [];
  const packUsage = content?.pack?.usage;
  for (const [shortcode, img] of Object.entries(content?.images || {})) {
    if (typeof img?.url !== "string" || !img.url.startsWith("mxc://")) continue;
    const usage = img.usage || packUsage;
    if (Array.isArray(usage) && usage.length && !usage.includes("sticker")) continue;
    out.push({ shortcode, url: img.url, body: img.body || shortcode, info: img.info || {} });
  }
  return out;
}
const libraryRoom = (alias) => accounts.flatMap((a) => a.client?.getRooms() || []).find((r) => r.getMyMembership() === "join" && (r.getCanonicalAlias() === alias || r.getAltAliases().includes(alias)));
const isPackLibrary = (room) => (CONFIG.gifPackRooms || []).some((a) => room.getCanonicalAlias() === a || room.getAltAliases().includes(a));

/** Joins (once per session) the company GIF libraries declared in config.js. */
function joinGifLibraries(acc) {
  if (!acc || acc.librariesJoined) return;
  acc.librariesJoined = true;
  for (const alias of CONFIG.gifPackRooms || []) {
    const server = alias.split(":").slice(1).join(":");
    const owner = accounts.find((a) => a.client?.getDomain() === server) || accounts[0];
    if (owner !== acc) continue;
    if (!acc.client.getRooms().some((r) => r.getMyMembership() === "join" && (r.getCanonicalAlias() === alias || r.getAltAliases().includes(alias))))
      acc.client.joinRoom(alias).catch((e) => console.warn("GIF library", alias, e.message));
  }
}

/** Every pack usable from a room: personal, room, company, enabled. */
function availablePacks(room) {
  const packs = [];
  const seen = new Set();
  const add = (r, stateKey, content, source) => {
    const id = r ? r.roomId + "|" + stateKey : "user";
    if (seen.has(id)) return;
    seen.add(id);
    packs.push({ id, room: r, stateKey, source, content: content || {}, name: content?.pack?.display_name || (r ? roomName(r) + (stateKey ? " · " + stateKey : "") : T("My GIFs")), images: packImages(content) });
  };
  add(null, "", client.getAccountData(PACK_USER)?.getContent(), "user");
  if (room) for (const ev of room.currentState.getStateEvents(PACK_STATE)) add(room, ev.getStateKey(), ev.getContent(), "room");
  for (const alias of CONFIG.gifPackRooms || []) {
    const r = libraryRoom(alias);
    if (r) for (const ev of r.currentState.getStateEvents(PACK_STATE)) add(r, ev.getStateKey(), ev.getContent(), "company");
  }
  const enabled = client.getAccountData(PACK_ROOMS)?.getContent()?.rooms || {};
  for (const [rid, keys] of Object.entries(enabled)) {
    const r = client.getRoom(rid);
    if (!r) continue;
    for (const sk of Object.keys(keys || {})) { const ev = r.currentState.getStateEvents(PACK_STATE, sk); if (ev) add(r, sk, ev.getContent(), "enabled"); }
  }
  return packs;
}

async function sendSticker(img, roomId, threadId) {
  try {
    await client.sendEvent(roomId, threadId || null, "m.sticker", { body: img.body, url: img.url, info: img.info });
    const recent = JSON.parse(localStorage.getItem("pticha.recentGifs") || "[]").filter((x) => x.url !== img.url);
    localStorage.setItem("pticha.recentGifs", JSON.stringify([img, ...recent].slice(0, 12)));
  } catch (e) { toast(T("Could not send the GIF: ") + (e.data?.error || e.message), true); }
}

function gifThumb(img, onClick, title) {
  const im = el("img", { alt: img.body, title: title || ":" + img.shortcode + ":", loading: "lazy", onclick: onClick });
  mediaUrl(img.url, 0, null, img.info?.mimetype).then((u) => { if (u) im.src = u; });
  return im;
}

function openGifPicker(anchor, roomId, threadId) {
  closePickers();
  const room = client.getRoom(roomId);
  const p = $("#gif-picker");
  const packs = availablePacks(room);
  let current = "all";
  const search = el("input", { placeholder: T("Search for a GIF") });
  const tabs = el("div", { class: "gif-tabs" });
  const grid = el("div", { class: "gif-grid" });
  const pick = (img) => { p.classList.add("hidden"); sendSticker(img, roomId, threadId); };
  const render = () => {
    const q = search.value.trim().toLowerCase();
    tabs.replaceChildren(...[["all", T("All")], ...packs.filter((k) => k.images.length).map((k) => [k.id, k.name])].map(([id, name]) =>
      el("button", { class: "chip-btn" + (current === id ? " on" : ""), onclick: () => { current = id; render(); } }, name)));
    grid.replaceChildren();
    const recent = JSON.parse(localStorage.getItem("pticha.recentGifs") || "[]");
    if (current === "all" && !q && recent.length) {
      grid.append(el("div", { class: "gif-grp" }, T("Recent")));
      recent.forEach((img) => grid.append(gifThumb(img, () => pick(img))));
    }
    let n = 0;
    for (const pack of packs) {
      if (current !== "all" && current !== pack.id) continue;
      const imgs = pack.images.filter((i) => !q || i.shortcode.toLowerCase().includes(q) || (i.body || "").toLowerCase().includes(q));
      if (!imgs.length) continue;
      if (current === "all") grid.append(el("div", { class: "gif-grp" }, pack.name));
      imgs.forEach((img) => { grid.append(gifThumb(img, () => pick(img))); n++; });
    }
    if (!n && !(current === "all" && !q && recent.length)) grid.append(el("div", { class: "gif-msg" }, packs.some((k) => k.images.length) ? T("No matching GIF.") : T("No GIFs available yet. Add some in “My GIFs” or in a room's pack.")));
  };
  const canManageRoom = room && room.currentState.maySendStateEvent(PACK_STATE, me);
  const foot = el("div", { class: "gif-foot" },
    el("button", { class: "btn small secondary", onclick: () => { p.classList.add("hidden"); packManager(null, ""); } }, T("My GIFs")),
    canManageRoom ? el("button", { class: "btn small secondary", onclick: () => { p.classList.add("hidden"); packManager(room, room.currentState.getStateEvents(PACK_STATE)[0]?.getStateKey() ?? ""); } }, T("This room's GIFs")) : null);
  search.addEventListener("input", render);
  p.replaceChildren(search, tabs, grid, foot);
  render();
  p.classList.remove("hidden");
  placeFloating(p, anchor, 420, 440);
  setTimeout(() => search.focus(), 10);
}

const slug = (s) => (s || "gif").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "gif";

/** Pack management: room = null for "My GIFs" (account data), otherwise the room pack. */
async function packManager(room, stateKey) {
  const content = room ? (room.currentState.getStateEvents(PACK_STATE, stateKey)?.getContent() || {}) : (client.getAccountData(PACK_USER)?.getContent() || {});
  const images = structuredClone(content.images || {});
  const name = el("input", { value: content.pack?.display_name || (room ? T("GIF from ") + roomName(room) : T("My GIFs")) });
  const grid = el("div", { class: "pack-grid" });
  const status = el("div", { class: "status-line" });
  const enabled = client.getAccountData(PACK_ROOMS)?.getContent()?.rooms || {};
  const everywhere = el("input", { type: "checkbox", checked: !!(room && enabled[room.roomId]?.[stateKey]) });
  const files = el("input", { type: "file", multiple: true, accept: "image/gif,image/png,image/webp,image/jpeg", "aria-label": T("Add GIFs or images") });
  // a whole folder (e.g. a collection of animated emojis downloaded from the web): every image in it
  const folder = el("input", { type: "file", multiple: true, "aria-label": T("Import a folder") });
  folder.setAttribute("webkitdirectory", "");
  const sizeNote = el("div", { class: "hint" });
  const render = () => {
    grid.replaceChildren(...Object.entries(images).map(([sc, img]) => el("div", { class: "pack-item" },
      gifThumb({ ...img, shortcode: sc }, null, img.body),
      el("input", { value: sc, title: T("Short name"), onchange: (e) => { const v = slug(e.target.value); if (v && v !== sc && !images[v]) { images[v] = images[sc]; delete images[sc]; } render(); } }),
      el("button", { class: "tb-btn", title: T("Remove"), html: icon("trash", 16), onclick: () => { delete images[sc]; render(); } }))));
    if (!Object.keys(images).length) grid.append(el("div", { class: "gif-msg" }, T("This pack is empty.")));
    // a pack is one Matrix event: 64 KB at most (about 250 images); beyond, it must be split into several packs
    const bytes = packBytes();
    sizeNote.textContent = tp(Object.keys(images).length, "{0} image", "{0} images") + " · " + T("{0}% of the size allowed for a pack", Math.round((bytes / PACK_MAX_BYTES) * 100));
    sizeNote.classList.toggle("error", bytes > PACK_MAX_BYTES);
  };
  const next = () => ({ ...content, pack: { ...(content.pack || {}), display_name: name.value.trim() || undefined, usage: ["sticker"] }, images });
  const packBytes = () => new TextEncoder().encode(JSON.stringify(next())).length;
  // upload: four files at a time, progress shown; only images; short name from the file name
  const upload = async (list) => {
    const todo = [...list].filter((f) => /^image\/(gif|png|webp|jpeg)$/.test(f.type) || /\.(gif|png|webp|jpe?g)$/i.test(f.name));
    let done = 0, failed = 0;
    const one = async (f) => {
      try {
        // A pack's GIFs are meant to be shared: they are uploaded without end-to-end encryption
        const type = f.type || ({ gif: "image/gif", png: "image/png", webp: "image/webp" }[f.name.split(".").pop().toLowerCase()] || "image/jpeg");
        const up = await client.uploadContent(f, { type, name: f.name });
        const info = { mimetype: type, size: f.size, ...((await imageSize(f)) || {}) };
        let sc = slug(f.name), i = 2;
        while (images[sc]) sc = slug(f.name) + "_" + i++;
        images[sc] = { url: up.content_uri, body: f.name.replace(/\.[a-z0-9]+$/i, ""), info };
      } catch (e) { failed++; console.warn("pack upload", f.name, e); }
      done++;
      status.textContent = T("Sending {0} / {1}…", done, todo.length);
    };
    const queue = [...todo];
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => { while (queue.length) await one(queue.shift()); }));
    status.textContent = failed ? tp(failed, "{0} file could not be sent", "{0} files could not be sent") : "";
    render();
  };
  files.addEventListener("change", async () => { await upload(files.files); files.value = ""; });
  folder.addEventListener("change", async () => { await upload(folder.files); folder.value = ""; });
  render();
  const ok = await modal(room ? T("Room GIFs") : T("My GIFs"), [
    el("p", { class: "hint", style: { marginTop: 0 } }, room ? T("These GIFs can be used by all room members. People who enable the pack can also use them in their other conversations.") : T("Your personal GIFs, available in all your conversations and synced across your devices.")),
    el("label", {}, T("Pack name"), name),
    el("label", {}, T("Add GIFs or images"), files),
    el("label", {}, T("Import a folder"), folder, el("div", { class: "hint" }, T("Every image of the folder is added; its file name becomes its short name (dancing_parrot.gif → :dancing_parrot:)."))),
    status,
    sizeNote,
    grid,
    room ? el("label", { class: "check" }, everywhere, T("Use this pack in all my conversations")) : null,
  ], [[T("Cancel"), "secondary", null], [T("Save"), "primary", () => {
    if (packBytes() <= PACK_MAX_BYTES) return true;
    toast(T("This pack is too big to be saved (a Matrix event is limited to 64 KB): remove images, or put them in another pack."), true);
    return KEEP;
  }]], { wide: true });
  if (!ok) return;
  try {
    if (room) {
      await client.sendStateEvent(room.roomId, PACK_STATE, next(), stateKey);
      const rooms = { ...(client.getAccountData(PACK_ROOMS)?.getContent()?.rooms || {}) };
      const cur = { ...(rooms[room.roomId] || {}) };
      if (everywhere.checked) cur[stateKey] = {}; else delete cur[stateKey];
      if (Object.keys(cur).length) rooms[room.roomId] = cur; else delete rooms[room.roomId];
      await client.setAccountData(PACK_ROOMS, { rooms });
    } else {
      await client.setAccountData(PACK_USER, next());
    }
    toast(T("GIF pack saved"), "ok");
  } catch (e) { toast(e.data?.error || e.message, true); }
}

/** "Add to my GIFs" from an image / sticker message. */
async function addToMyGifs(ev) {
  const c = ev.getContent();
  try {
    let url = c.url, info = { ...(c.info || {}) };
    delete info.thumbnail_file; delete info.thumbnail_url; delete info.thumbnail_info;
    if (!url && c.file) {
      // Encrypted image: unencrypted copy, reserved for your personal pack
      if (!(await confirmModal(T("Add to my GIFs"), T("This image comes from an encrypted conversation. An unencrypted copy will be uploaded to your server for your personal pack."), T("Add")))) return;
      const blob = await (await fetch(await mediaUrl(c.file.url, 0, c.file, c.info?.mimetype))).blob();
      url = (await client.uploadContent(blob, { type: c.info?.mimetype || blob.type })).content_uri;
    }
    if (!url) throw new Error(T("image not found"));
    const content = structuredClone(client.getAccountData(PACK_USER)?.getContent() || {});
    content.images ||= {};
    if (Object.values(content.images).some((i) => i.url === url)) return toast(T("Already in your GIFs"));
    let sc = slug(c.body), i = 2;
    while (content.images[sc]) sc = slug(c.body) + "_" + i++;
    content.images[sc] = { url, body: (c.body || sc).replace(/\.[a-z0-9]+$/i, ""), info };
    content.pack = { display_name: T("My GIFs"), usage: ["sticker"], ...(content.pack || {}) };
    await client.setAccountData(PACK_USER, content);
    toast(T("Added to your GIFs (:{0}:)", sc), "ok");
  } catch (e) { toast(T("Could not add: ") + (e.data?.error || e.message), true); }
}

// ======================================================================
//  Context bar
// ======================================================================
let ctxView = null;          // { kind, render, back }
function openContext(kind, title, nodes, back = null) {
  ctxView = { kind, back };
  if (kind !== "thread") { threadComposer?.destroy(); threadComposer = null; }
  $("#cb-title").textContent = title;
  $("#cb-back").classList.toggle("hidden", !back);
  $("#cb-body").replaceChildren(...[nodes].flat().filter(Boolean));
  hydrateIcons($("#cb-body"));
  $("#contextbar").classList.remove("hidden");
  $$(".rh-tools .tb-btn").forEach((b) => b.classList.toggle("active", b.id === "tb-" + kind || (kind === "thread" && b.id === "tb-threads")));
}
function closeContext() {
  threadComposer?.destroy(); threadComposer = null;
  ctxView = null;
  $("#contextbar").classList.add("hidden");
  $$(".rh-tools .tb-btn").forEach((b) => b.classList.remove("active"));
}
$("#cb-close").addEventListener("click", closeContext);
$("#cb-back").addEventListener("click", () => ctxView?.back?.());
const toggleCtx = (kind, fn) => () => (ctxView?.kind === kind ? closeContext() : fn());
$("#tb-info").addEventListener("click", toggleCtx("info", () => showInfo()));
$("#tb-members").addEventListener("click", toggleCtx("members", () => showMembers()));
$("#tb-threads").addEventListener("click", toggleCtx("threads", () => showThreads()));
$("#tb-search").addEventListener("click", toggleCtx("search", () => showSearch()));
$("#tb-mentions").addEventListener("click", toggleCtx("mentions", () => showMentions()));
$("#tb-more").addEventListener("click", (e) => {
  const room = client.getRoom(currentRoomId);
  menuAt(e.currentTarget, [
    { icon: "file", label: T("Files"), action: showFiles },
    { icon: "pin", label: T("Pinned messages"), action: showPinned },
    "-",
    { icon: "bell", label: T("Notifications…"), action: () => { const r = e.target.getBoundingClientRect(); showMenu(r.left - 200, r.bottom, roomNotifItems(room)); } },
    !isDM(room) ? { icon: "user", label: T("Invite users"), action: inviteModal } : null,
    room.currentState.maySendStateEvent("m.room.name", me) && !isDM(room) ? { icon: "edit", label: T("Edit room"), action: editRoomModal } : null,
    { icon: "download", label: T("Export the conversation…"), action: () => exportModal(room) },
    !isDM(room) ? { icon: "bell", label: T("Who can notify the whole room…"), action: () => roomNotifyDiagnostic(room, roomClient(room).getUserId()) } : null,
    "-",
    { icon: "door", label: T("Leave"), danger: true, action: () => leaveRoom(room) },
  ], { alignRight: true });
});

function showInfo() {
  const room = client.getRoom(currentRoomId);
  if (!room) return;
  if (isDM(room)) return showUser(dmPartner(room));
  const topic = room.currentState.getStateEvents("m.room.topic", "")?.getContent().topic;
  const alias = room.getCanonicalAlias();
  const canEdit = room.currentState.maySendStateEvent("m.room.name", me);
  openContext("info", T("Room information"), el("div", { class: "cb-pad" },
    el("div", { class: "info-center" }, roomAvatar(room, 120), el("h3", {}, roomName(room)), el("div", { class: "sub" }, isPublic(room) ? T("Public room") : T("Private room"))),
    topic ? el("div", { class: "info-field" }, el("b", {}, T("Topic")), el("div", { html: linkify(topic) })) : null,
    alias ? el("div", { class: "info-field" }, el("b", {}, T("Address")), el("div", {}, alias)) : null,
    el("div", { class: "info-field" }, el("b", {}, T("Members")), el("div", {}, String(room.getJoinedMemberCount()))),
    el("div", { class: "info-field" }, el("b", {}, T("Encryption")), el("div", {}, room.hasEncryptionStateEvent() ? T("End-to-end encrypted") : T("Not encrypted"))),
    el("div", { class: "cb-actions" },
      canEdit ? el("button", { class: "btn secondary", onclick: editRoomModal }, T("Edit")) : null,
      el("button", { class: "btn secondary", onclick: inviteModal }, T("Invite")),
      el("button", { class: "btn secondary", onclick: () => { navigator.clipboard.writeText(`https://matrix.to/#/${alias || room.roomId}`); toast(T("Link copied"), "ok"); } }, T("Copy link")),
      el("button", { class: "btn secondary-danger", onclick: () => leaveRoom(room) }, T("Leave")))));
}

async function showMembers() {
  const room = client.getRoom(currentRoomId);
  const filter = el("input", { placeholder: T("Search for a member") });
  const sel = el("select", {}, el("option", { value: "online" }, T("Online")), el("option", { value: "all" }, T("All")));
  sel.value = "all";
  const list = el("div", { class: "cb-list" });
  const render = () => {
    const q = filter.value.toLowerCase();
    list.innerHTML = "";
    const members = [...room.getJoinedMembers(), ...room.getMembersWithMembership("invite")]
      .filter((m) => (!q || m.name.toLowerCase().includes(q) || m.userId.toLowerCase().includes(q)) && (sel.value === "all" || presenceOf(m.userId) !== "offline"))
      .sort((a, b) => b.powerLevel - a.powerLevel || a.name.localeCompare(b.name, "fr"));
    for (const m of members) {
      const role = m.membership === "invite" ? T("Invited") : powerLabel(room, m.userId);
      const av = el("span", { class: "sb-av", style: { position: "relative", display: "flex" } }, userAvatar(m.userId, 28, room), el("span", { class: "bullet " + presenceOf(m.userId), style: { position: "absolute", right: "-3px", bottom: "-3px", border: "2px solid var(--bg-panel)" } }));
      list.append(el("div", { class: "member", onclick: () => showUser(m.userId, showMembers) }, av,
        el("div", { class: "mn" }, el("div", {}, m.name, role ? el("span", { class: "m-role" }, role) : null), el("div", {}, m.userId))));
    }
    if (!members.length) list.append(el("div", { class: "empty" }, T("No members")));
  };
  filter.addEventListener("input", render);
  sel.addEventListener("change", render);
  openContext("members", T("Members ({0})", room.getJoinedMemberCount()), [el("div", { class: "cb-filter" }, filter, sel), list,
    !isDM(room) ? el("div", { class: "cb-footer" }, el("button", { class: "btn primary", onclick: inviteModal }, T("Invite"))) : null]);
  render();
  room.loadMembersIfNeeded().then(render).catch(() => {});
}

function showThreads() {
  const room = client.getRoom(currentRoomId);
  const filter = el("select", {}, el("option", { value: "all" }, T("All")), el("option", { value: "mine" }, T("Followed")), el("option", { value: "unread" }, T("Unread")));
  const search = el("input", { placeholder: T("Search threads") });
  const list = el("div");
  const render = () => {
    const q = search.value.toLowerCase();
    let threads = room.getThreads().filter((t) => t.rootEvent);
    if (filter.value === "mine") threads = threads.filter((t) => t.hasCurrentUserParticipated || t.rootEvent?.getSender() === me);
    if (filter.value === "unread") threads = threads.filter((t) => room.getThreadUnreadNotificationCount(t.id, sdk.NotificationCountType.Total) > 0);
    if (q) threads = threads.filter((t) => eventPreviewText(t.rootEvent).toLowerCase().includes(q));
    threads.sort((a, b) => (b.replyToEvent?.getTs() || 0) - (a.replyToEvent?.getTs() || 0));
    list.innerHTML = "";
    for (const t of threads) {
      const root = t.rootEvent;
      const unread = room.getThreadUnreadNotificationCount(t.id, sdk.NotificationCountType.Total);
      list.append(el("div", { class: "thread-row", onclick: () => openThread(t.id, showThreads) }, userAvatar(root.getSender(), 36, room),
        el("div", { class: "tr-main" }, el("div", { class: "m-head" }, el("span", { class: "m-name" }, root.sender?.name || root.getSender()), el("span", { class: "m-time" }, fmtShort(root.getTs()))),
          el("div", { class: "tr-text" }, eventPreviewText(root)),
          el("div", { class: "tr-meta" }, tp(t.length, "{0} reply", "{0} replies"), t.replyToEvent ? T(" · last {0}", fmtAgo(t.replyToEvent.getTs())) : "", unread ? el("span", { class: "badge danger" }, unread) : null))));
    }
    if (!threads.length) list.append(el("div", { class: "empty" }, T("No threads")));
  };
  filter.addEventListener("change", render);
  search.addEventListener("input", render);
  openContext("threads", T("Threads"), [el("div", { class: "cb-filter" }, search, filter), list]);
  render();
  // Full thread list from the server (including those whose root is not loaded)
  room.createThreadsTimelineSets().then(() => room.fetchRoomThreads()).then(() => { if (ctxView?.kind === "threads") render(); }).catch((e) => console.warn("threads", e));
}

let openThreadId = null;
async function openThread(threadId, back = null) {
  const room = client.getRoom(currentRoomId);
  let thread = room.getThread(threadId);
  if (!thread) {
    const root = findEvent(room, threadId);
    if (!root) return toast(T("Thread not found"), true);
    thread = room.createThread(threadId, root, [], false);
  }
  openThreadId = threadId;
  const tl = el("div", { class: "timeline" });
  const composerHost = el("div");
  openContext("thread", T("Thread"), [tl, composerHost], back || (() => showThreads()));
  $("#cb-body").style.display = "flex";
  threadComposer?.destroy();
  threadComposer = new Composer({ room, threadId, host: composerHost });
  threadComposer.focus();
  tl.addEventListener("scroll", async () => {
    if (tl.scrollTop < 100 && thread.liveTimeline.getPaginationToken(sdk.EventTimeline.BACKWARDS) && !tl._loading) {
      tl._loading = true;
      try { await client.paginateEventTimeline(thread.liveTimeline, { backwards: true, limit: 50 }); } catch {}
      tl._loading = false;
      refreshThreadView();
    }
  });
  refreshThreadView(true);
}
function refreshThreadView(force = false) {
  if (ctxView?.kind !== "thread" || !openThreadId) return;
  const room = client.getRoom(currentRoomId);
  const thread = room?.getThread(openThreadId);
  const tl = $("#cb-body .timeline");
  if (!thread || !tl) return;
  const atBottom = force || isAtBottom(tl);
  const evs = [...thread.events, ...room.getPendingEvents().filter((e) => e.threadRootId === openThreadId)];
  const root = thread.rootEvent || findEvent(room, openThreadId);
  const all = (root && !evs.some((e) => e.getId() === root.getId()) ? [root, ...evs] : evs).filter(isDisplayable);
  reconcile(tl, buildEventNodes(all, { room, thread, inThread: true }));
  if (atBottom) tl.scrollTop = tl.scrollHeight;
  markFound(tl);
  if (found.id && Date.now() < found.until) tl.querySelector(`.msg[data-id="${CSS.escape(found.id)}"]`)?.scrollIntoView({ block: "center" });
  const last = thread.events[thread.events.length - 1];
  if (last && !last.getId().startsWith("~") && document.hasFocus()) client.sendReadReceipt(last).catch(() => {});
}

function hitList(evs, room, emptyText) {
  if (!evs.length) return el("div", { class: "empty" }, emptyText);
  return evs.map((ev) => el("div", { class: "search-hit", onclick: () => jumpToEvent(room.roomId, ev.getId(), accOf(room)?.rec.id, ev.threadRootId) },
    el("div", { class: "m-head" }, userAvatar(ev.getSender(), 20, room), el("span", { class: "m-name" }, ev.sender?.name || ev.getSender()), el("span", { class: "m-time" }, new Date(ev.getTs()).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }))),
    el("div", { class: "m-body" }, eventPreviewText(ev).slice(0, 300))));
}
function allLoadedEvents(room) {
  return [...room.getLiveTimeline().getEvents(), ...room.getThreads().flatMap((t) => t.events)].filter(isMessageEvent);
}

// Message search (Ctrl+F: this room; Ctrl+Shift+F: every room of every account).
// Security: unencrypted rooms → server search (the server already holds these messages); encrypted rooms →
// on this device only, in messages decrypted in memory. Nothing is written to disk,
// nothing from an encrypted room is sent to the server; results shown as text (no HTML).
/** Searched text of a message: its preview, plus the file name of an attachment (found by name). */
function searchText(ev) {
  const c = ev.getContent(), preview = eventPreviewText(ev);
  return ["m.image", "m.video", "m.audio"].includes(c.msgtype) && c.body && !preview.includes(c.body) ? T("{0}: ", preview) + c.body : preview;
}
function hlNodes(text, q) {
  return highlight(text, q).map((seg) => (seg.hit ? el("mark", {}, seg.text) : document.createTextNode(seg.text)));
}
async function jumpToEvent(roomId, eventId, accId, threadRootId) {
  await openRoom(roomId, true, accId, { keepSearch: true });
  if (threadRootId && threadRootId !== eventId) {
    await openThread(threadRootId);
    // reply of a thread: highlighted in the thread panel once it is shown
    for (let i = 0; i < 25 && !$(`#cb-body .msg[data-id="${CSS.escape(eventId)}"]`); i++) await new Promise((r) => setTimeout(r, 200));
    return scrollToEvent(eventId, { focus: true, inThread: true });
  }
  const room = client.getRoom(roomId);
  // Old message: load history until it is found (15 pages at most)
  for (let i = 0; i < 15 && room && !$(`.msg[data-id="${CSS.escape(eventId)}"]`); i++) {
    if (!room.getLiveTimeline().getPaginationToken(sdk.EventTimeline.BACKWARDS)) break;
    if (room.findEventById(eventId)) { renderTimeline(); break; }
    try { await client.scrollback(room, 50); } catch { break; }
    renderTimeline();
  }
  scrollToEvent(eventId, { focus: true });
}
function showSearch(scope = currentRoomId ? "room" : "all") {
  const box = el("input", { placeholder: T("Search messages"), "aria-label": T("Search messages"), type: "search" });
  const scopeSel = el("select", { "aria-label": T("Search scope") },
    currentRoomId ? el("option", { value: "room" }, T("This room")) : null, el("option", { value: "all" }, T("All rooms")));
  scopeSel.value = scope;
  const res = el("div", { role: "list", "aria-live": "polite" });
  const note = el("div", { class: "tl-info" });
  let t, gen = 0;
  const scopeRooms = () => scopeSel.value === "room" && currentRoomId ? [client.getRoom(currentRoomId)].filter(Boolean) : mergedRooms("all").map((x) => x.room);
  const run = async () => {
    const q = box.value.trim(), my = ++gen;
    const rooms = scopeRooms();
    const encrypted = rooms.filter((r) => r.hasEncryptionStateEvent());
    // Older messages: the server only searches unencrypted rooms, and does not ignore accents;
    // loading history enables on-device search (accents ignored, encrypted rooms included)
    note.replaceChildren(encrypted.length
      ? tp(encrypted.length, "Encrypted room: searched on this device, in the messages already loaded. ", "{0} encrypted rooms: searched on this device, in the messages already loaded. ")
      : T("Older messages: server search (exact accents). "),
    el("button", { class: "btn-link", onclick: loadMoreHistory }, T("Load more history")));
    if (terms(q).join("").length < 2) return res.replaceChildren();
    const hits = new Map();
    for (const r of rooms) {
      for (const e of allLoadedEvents(r)) if (!e.isRedacted() && matches(searchText(e), q)) hits.set(e.getId(), { ev: e, room: r });
    }
    // Server: unencrypted rooms only, account by account
    for (const acc of accounts) {
      const ids = rooms.filter((r) => r.client === acc.client && !r.hasEncryptionStateEvent()).map((r) => r.roomId);
      if (!ids.length) continue;
      try {
        const r = await acc.client.searchRoomEvents({ term: q, filter: { rooms: ids } });
        for (const sr of r.results) {
          const e = sr.context.getEvent();
          // the server also returns room names and topics: messages only
          if (!hits.has(e.getId()) && !e.isRedacted?.() && isMessageEvent(e)) hits.set(e.getId(), { ev: e, room: acc.client.getRoom(e.getRoomId()) });
        }
      } catch {}
    }
    if (my !== gen) return;
    const list = [...hits.values()].filter((h) => h.room).sort((a, b) => b.ev.getTs() - a.ev.getTs()).slice(0, 200);
    if (!list.length) return res.replaceChildren(el("div", { class: "empty" }, T("No results")));
    res.replaceChildren(...list.map(({ ev, room }) => el("div", { class: "search-hit", role: "listitem", tabindex: "0",
      onclick: () => jumpToEvent(room.roomId, ev.getId(), accOf(room)?.rec.id, ev.threadRootId),
      onkeydown: (e) => { if (e.key === "Enter") e.currentTarget.click(); } },
      el("div", { class: "m-head" }, userAvatar(ev.getSender(), 20, room), el("span", { class: "m-name" }, ev.sender?.name || ev.getSender()),
        scopeSel.value === "all" ? el("span", { class: "hit-room" }, "· " + roomName(room)) : null,
        el("span", { class: "m-time" }, new Date(ev.getTs()).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" }))),
      el("div", { class: "m-body" }, ...hlNodes(snippet(searchText(ev), q), q)))));
  };
  async function loadMoreHistory(e) {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = T("Loading…");
    // In memory only: 100 more messages per room (30 most recent rooms at most)
    const list = scopeRooms().sort((a, c) => lastActivity(c) - lastActivity(a)).slice(0, 30);
    for (const r of list) { try { await r.client.scrollback(r, 100); } catch {} }
    b.disabled = false;
    b.textContent = T("Load more history");
    run();
  }
  box.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 300); });
  box.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(t); run(); } });
  scopeSel.addEventListener("change", run);
  const nodes = [el("div", { class: "cb-filter search-bar" }, box, scopeSel), note, res];
  if (currentRoomId) openContext("search", T("Search messages"), nodes);
  else {
    // Home (no room open): the side panel does not exist, search opens in a dialog
    closeTopModal();
    res.addEventListener("click", (e) => { if (e.target.closest(".search-hit")) closeTopModal(); }, true);
    modal(T("Search all rooms"), el("div", { class: "search-modal" }, ...nodes), [], { wide: true });
  }
  // focus in the search field at once, and again once the click or shortcut that opened it is over
  box.focus();
  setTimeout(() => { if (document.activeElement !== box) box.focus(); }, 60);
  run();
}

function showMentions() {
  const room = client.getRoom(currentRoomId);
  const evs = allLoadedEvents(room).filter((e) => e.getSender() !== me && client.getPushActionsForEvent(e)?.tweaks?.highlight).reverse();
  openContext("mentions", T("Mentions"), [hitList(evs, room, T("No mentions in the loaded messages."))].flat());
}

function showFiles() {
  const room = client.getRoom(currentRoomId);
  const files = allLoadedEvents(room).filter((e) => !e.isRedacted() && ["m.image", "m.file", "m.video", "m.audio"].includes(e.getContent().msgtype)).reverse();
  const nodes = files.map((ev) => {
    const c = ev.getContent();
    const th = el("span", { class: "fthumb", html: icon("file", 20) });
    if (c.msgtype === "m.image") mediaUrl(c.info?.thumbnail_url || c.info?.thumbnail_file?.url || c.url || c.file?.url, 0, c.info?.thumbnail_file || c.file, c.info?.mimetype).then((u) => { if (u) { th.innerHTML = ""; th.style.backgroundImage = `url("${u}")`; } });
    return el("div", { class: "file-row" }, th,
      el("div", { class: "fmeta" }, el("div", { onclick: () => downloadAttachment(c), title: T("Download") }, c.body || T("file")),
        el("div", {}, `${ev.sender?.name || ev.getSender()} · ${new Date(ev.getTs()).toLocaleDateString(locale())} · ${fmtSize(c.info?.size)}`)),
      el("button", { class: "tb-btn", title: T("Download"), html: icon("download", 18), onclick: () => downloadAttachment(c) }));
  });
  openContext("files", T("Files"), nodes.length ? nodes : el("div", { class: "empty" }, T("No files in the loaded history.")));
}

async function showPinned() {
  const room = client.getRoom(currentRoomId);
  const ids = [...(room.currentState.getStateEvents("m.room.pinned_events", "")?.getContent()?.pinned || [])].reverse();
  openContext("pinned", T("Pinned messages"), el("div", { class: "tl-info" }, T("Loading…")));
  const evs = [];
  for (const id of ids) {
    let ev = findEvent(room, id);
    if (!ev) {
      try { ev = new sdk.MatrixEvent(await client.fetchRoomEvent(room.roomId, id)); await client.decryptEventIfNeeded(ev); } catch { continue; }
      if (!ev.sender) ev.sender = room.getMember(ev.getSender());
    }
    evs.push(ev);
  }
  if (ctxView?.kind === "pinned") openContext("pinned", T("Pinned messages"), [hitList(evs, room, T("No pinned messages."))].flat());
}

async function showUser(userId, back = null) {
  const room = client.getRoom(currentRoomId);
  const m = room?.getMember(userId);
  let profile = profileCache.get(userId) || {};
  try { profile = await client.getProfileInfo(userId); profileCache.set(userId, profile); } catch {}
  const name = m?.name || profile.displayname || client.getUser(userId)?.displayName || userId;
  const p = presenceOf(userId);
  const isMe = userId === me;
  const myPl = room?.getMember(me)?.powerLevel ?? 0;
  const canKick = room && !isMe && m?.membership === "join" && room.currentState.hasSufficientPowerLevelFor("kick", myPl) && myPl > (m?.powerLevel ?? 0);
  const verif = el("div", {}, "…");
  client.getCrypto()?.getUserVerificationStatus(userId).then((s) => { verif.textContent = s.isCrossSigningVerified() ? T("✔ Identity verified") : s.wasCrossSigningVerified() ? T("⚠ Identity changed since the last verification") : T("Identity not verified"); }).catch(() => (verif.textContent = T("Unknown")));
  const statusMsg = client.getUser(userId)?.presenceStatusMsg;
  openContext("user", T("User information"), el("div", { class: "cb-pad" },
    el("div", { class: "info-center" }, avatarEl(userId, name, m?.getMxcAvatarUrl() || profile.avatar_url, 120), el("h3", {}, name),
      el("div", { class: "sub", style: { display: "flex", gap: "6px", justifyContent: "center", alignItems: "center" } }, el("span", { class: "bullet " + p }), PRESENCE_LABEL[p])),
    statusMsg ? el("div", { class: "info-field" }, el("b", {}, T("Status")), el("div", {}, statusMsg)) : null,
    el("div", { class: "info-field" }, el("b", {}, T("Username")), el("div", {}, userId)),
    m && room && !isDM(room) ? el("div", { class: "info-field" }, el("b", {}, T("Role")), el("div", {}, powerLabel(room, userId) || T("Member"))) : null,
    el("div", { class: "info-field" }, el("b", {}, T("Security")), verif),
    el("div", { class: "cb-actions" },
      !isMe ? el("button", { class: "btn primary", onclick: () => startDM([userId]) }, T("Direct message")) : null,
      !isMe ? el("button", { class: "btn secondary", onclick: () => verifyUser(userId) }, T("Verify")) : null,
      canKick ? el("button", { class: "btn secondary-danger", onclick: async () => {
        if (await confirmModal(T("Remove from the room"), T("Remove {0} from this room?", name), T("Remove"), true)) client.kick(room.roomId, userId).catch((e) => toast(e.data?.error || e.message, true));
      } }, T("Remove from the room")) : null)), back);
}

// ======================================================================
//  Creation, directory, direct messages
// ======================================================================
/** Opens a room, joining it first if needed. confirm: asked before joining (link in a message, chosen by its sender). */
async function joinAndOpen(idOrAlias, { confirm = false, via = [] } = {}) {
  idOrAlias = normalizeRoomAddress(idOrAlias, client.getDomain());
  if (!idOrAlias) return;
  const existing = client.getRooms().find((r) => r.roomId === idOrAlias || r.getCanonicalAlias() === idOrAlias || r.getAltAliases().includes(idOrAlias));
  if (existing?.getMyMembership() === "join") return openRoom(existing.roomId, true, activeAcc?.rec.id);
  if (confirm && !await confirmModal(T("Join the room"), T("Do you want to join {0}? Its members will see that you have joined.", idOrAlias), T("Join"))) return;
  try {
    const r = await client.joinRoom(idOrAlias, via.length ? { viaServers: via } : undefined);
    let tries = 0;
    const wait = () => (client.getRoom(r.roomId) ? openRoom(r.roomId, true, activeAcc?.rec.id) : ++tries < 150 && setTimeout(wait, 200));
    wait();
  } catch (e) { toast(T("Could not join: ") + (e.data?.error || e.message), true); }
}

async function startDM(userIds) {
  userIds = userIds.map((u) => normalizeUserId(u, client.getDomain()));
  const map = directMap();
  if (userIds.length === 1) {
    const existing = (map[userIds[0]] || []).map((id) => client.getRoom(id)).find((r) => r && ["join", "invite"].includes(r.getMyMembership()));
    if (existing) return openRoom(existing.roomId, true, activeAcc?.rec.id);
  }
  try {
    const { room_id } = await client.createRoom({
      is_direct: true, invite: userIds, preset: "trusted_private_chat",
      initial_state: [{ type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } }],
    });
    for (const u of userIds) map[u] = [...(map[u] || []), room_id];
    await client.setAccountData("m.direct", map);
    const wait = () => (client.getRoom(room_id) ? openRoom(room_id, true, activeAcc?.rec.id) : setTimeout(wait, 200));
    wait();
  } catch (e) { toast(e.data?.error || e.message, true); }
}

/** User picker with chips (multiple selection). */
function userPicker(multi = true) {
  const chosen = new Map();
  const inp = el("input", { placeholder: T("Name or @user:server") });
  const chips = el("div", { class: "chips" });
  const list = el("div", { style: { marginTop: "6px", maxHeight: "240px", overflow: "auto" } });
  const renderChips = () => { chips.replaceChildren(...[...chosen].map(([id, n]) => el("span", { class: "chip" }, avatarEl(id, n, null, 20), n, el("button", { html: icon("close", 14), onclick: () => { chosen.delete(id); renderChips(); } })))); };
  const choose = (id, n) => { if (!multi) chosen.clear(); chosen.set(id, n || id); inp.value = ""; list.innerHTML = ""; renderChips(); inp.focus(); };
  let t;
  inp.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const q = inp.value.trim();
      list.innerHTML = "";
      if (q.length < 2) return;
      let results = [];
      try { results = (await client.searchUserDirectory({ term: q, limit: 10 })).results; } catch {}
      if (/^@[^:]+:.+/.test(q) && !results.some((u) => u.user_id === q)) results.unshift({ user_id: q });
      for (const u of results.filter((x) => x.user_id !== me)) list.append(el("div", { class: "dir-row", style: { cursor: "pointer" }, onclick: () => choose(u.user_id, u.display_name) },
        avatarEl(u.user_id, u.display_name || u.user_id, u.avatar_url, 28), el("div", { class: "mn" }, el("div", {}, u.display_name || u.user_id), el("div", {}, u.user_id))));
    }, 250);
  });
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && inp.value.trim()) { e.preventDefault(); e.stopPropagation(); choose(normalizeUserId(inp.value, client.getDomain())); } });
  return { node: [inp, chips, list], get: () => [...chosen.keys()] };
}

async function newDMModal() {
  if (!(await pickAccount(T("New direct message: with which account?")))) return;
  const p = userPicker(true);
  const v = await modal(T("Direct message"), [el("p", { class: "hint", style: { marginTop: 0 } }, T("Choose one or more people. With more than one person, a group conversation is created.")), el("label", {}, T("People"), p.node)],
    [[T("Cancel"), "secondary", null], [T("Create"), "primary", () => p.get()]]);
  if (v?.length) startDM(v);
}

/** Invites people to the open room, or to the given room (e.g. a space). */
async function inviteModal(target) {
  const roomId = typeof target === "string" ? target : currentRoomId;
  const p = userPicker(true);
  const v = await modal(T("Invite users"), el("label", {}, T("People"), p.node), [[T("Cancel"), "secondary", null], [T("Invite"), "primary", () => p.get()]]);
  for (const uid of v || []) client.invite(roomId, uid).then(() => toast(T("Invitation sent to {0}", uid), "ok")).catch((e) => toast(e.data?.error || e.message, true));
}

async function createRoomModal() {
  if (!(await pickAccount(T("Create a room: on which account?")))) return;
  const name = el("input", { placeholder: T("room-name") });
  const topic = el("input", { placeholder: T("Optional") });
  const priv = el("input", { type: "checkbox", checked: true });
  const ro = el("input", { type: "checkbox" });
  const enc = el("input", { type: "checkbox", checked: true });
  const everyone = el("input", { type: "checkbox", checked: true });
  const alias = el("input", { placeholder: T("Optional, e.g. general") });
  const p = userPicker(true);
  const ok = await modal(T("Create a room"), [
    el("label", {}, T("Name"), name),
    el("label", {}, T("Topic"), topic),
    el("label", {}, T("Members"), p.node),
    el("label", { class: "check" }, priv, el("span", {}, T("Private"), el("div", { class: "hint" }, T("Only invited people can join.")))),
    el("label", { class: "check" }, ro, el("span", {}, T("Read-only"), el("div", { class: "hint" }, T("Only moderators can write.")))),
    el("label", { class: "check" }, enc, el("span", {}, T("End-to-end encrypted"), el("div", { class: "hint" }, T("Cannot be turned off afterwards.")))),
    el("label", { class: "check" }, everyone, el("span", {}, T("Everyone can notify the whole room"), el("div", { class: "hint" }, T("@room, @all and @here notify every member. Otherwise only moderators can.")))),
    el("label", {}, T("Room address"), alias, el("div", { class: "hint" }, T("Lets people join it via #address:{0}", client.getDomain()))),
  ], [[T("Cancel"), "secondary", null], [T("Create"), "primary", () => (name.value.trim() ? true : (toast(T("Enter a name"), true), KEEP))]]);
  if (!ok) return;
  try {
    const opts = { name: name.value.trim(), topic: topic.value.trim() || undefined, preset: priv.checked ? "private_chat" : "public_chat", visibility: priv.checked ? "private" : "public", invite: p.get(), initial_state: [] };
    if (alias.value.trim()) opts.room_alias_name = alias.value.trim().replace(/^#/, "").split(":")[0];
    if (enc.checked) opts.initial_state.push({ type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } });
    opts.power_level_content_override = { ...(ro.checked ? { events_default: 50 } : {}), ...(everyone.checked ? { notifications: { room: 0 } } : {}) };
    const { room_id } = await client.createRoom(opts);
    // created while a space is selected: added to it (when allowed)
    const space = currentSpace();
    if (space && accOf(space)?.client === client && canEditSpace(space)) await addToSpace(space, room_id).catch((e) => toast(e.data?.error || e.message, true));
    let tries = 0;
    const wait = () => (client.getRoom(room_id) ? openRoom(room_id, true, activeAcc?.rec.id) : ++tries < 150 && setTimeout(wait, 200));
    wait();
  } catch (e) { toast(e.data?.error || e.message, true); }
}

/** Why @room is allowed or not here: account, levels and where they come from, who can change it; copiable for support. */
function roomNotifyDiagnostic(room, userId) {
  const d = notifyRights(room, userId);
  const lvl = (n) => (n === Infinity ? T("unlimited (room creator)") : String(n));
  const levelFrom = { creator: T("creator of a version {0} room: no limit", d.roomVersion), users: T("set for you in the room"),
    users_default: T("level of every member of the room"), default: T("Matrix default: 0"), "no-power-levels": T("the room has no permissions setting: creator 100, others 0") }[d.levelFrom];
  const requiredFrom = d.requiredFrom === "room" ? T("set in the room") : T("Matrix default, not set in the room");
  // who can change the setting: level needed to change the permissions of the room
  const changeLevel = d.pl?.events?.["m.room.power_levels"] ?? d.pl?.state_default ?? 50;
  const admins = room.getJoinedMembers().filter((m) => notifyRightsLevel(room, m.userId) >= changeLevel).map((m) => `${m.name} (${m.userId})`);
  const rows = [
    [T("Account"), userId],
    [T("Room"), `${roomName(room)} (${room.roomId})`],
    [T("Room version"), d.roomVersion + (d.createKnown ? "" : " — " + T("creation event not loaded"))],
    [T("Your level"), `${lvl(d.level)} — ${levelFrom}`],
    [T("Level needed for @room"), `${d.required} — ${requiredFrom}`],
    [T("Matrix library's answer"), (d.sdk ? T("allowed") : T("refused")) + (d.sdkLevel !== null ? ` (${T("level")} ${lvl(d.sdkLevel)})` : "") + (d.member ? "" : " — " + T("your membership is not loaded"))],
    [T("Result"), d.allowed ? T("allowed") : T("refused")],
    [T("Who can change it"), admins.length ? admins.join(", ") : T("nobody among the members loaded")],
  ];
  const canFix = !d.allowed && room.currentState.maySendStateEvent("m.room.power_levels", userId);
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n");
  modal(T("Who can notify the whole room"), [
    el("table", { class: "diag" }, rows.map(([k, v]) => el("tr", {}, el("th", {}, k), el("td", {}, v)))),
    el("p", { class: "hint" }, d.allowed ? T("You may use @room, @all and @here here.")
      : canFix ? T("You can allow every member to notify the whole room.")
        : T("Ask one of the people above to change “Who can notify the whole room” in Edit room.")),
  ], [
    [T("Copy the diagnostic"), "secondary", () => { navigator.clipboard.writeText(text); toast(T("Diagnostic copied"), "ok"); return KEEP; }],
    canFix ? [T("Allow everyone"), "primary", async () => {
      try {
        const fresh = room.currentState.getStateEvents("m.room.power_levels", "")?.getContent() || {};
        await roomClient(room).sendStateEvent(room.roomId, "m.room.power_levels", { ...fresh, notifications: { ...(fresh.notifications || {}), room: 0 } }, "");
        toast(T("Everyone can now notify the whole room."), "ok");
      } catch (e) { toast(e.data?.error || e.message, true); }
    }] : null,
    [T("Close"), "primary", null],
  ].filter(Boolean));
  dbg.log("info", "rights", text.replace(/\n/g, " | "));
}
const notifyRightsLevel = (room, userId) => notifyRights(room, userId).level;

async function editRoomModal() {
  const room = client.getRoom(currentRoomId);
  const name = el("input", { value: room.name });
  const topic = el("textarea", { rows: 3 }, room.currentState.getStateEvents("m.room.topic", "")?.getContent().topic || "");
  const avatar = el("input", { type: "file", accept: "image/*" });
  // Who may notify the whole room (@room / @all / @here): Matrix power level "notifications.room" (default 50)
  const pl = room.currentState.getStateEvents("m.room.power_levels", "")?.getContent() || {};
  const roomNotifLevel = pl.notifications?.room ?? 50;
  const canEditLevels = room.currentState.maySendStateEvent("m.room.power_levels", me);
  const who = el("select", { "aria-label": T("Who can notify the whole room") },
    [[0, T("Everyone")], [50, T("Moderators")], [100, T("Administrators")]].map(([v, l]) => el("option", { value: v, selected: roomNotifLevel === v }, l)));
  if (![0, 50, 100].includes(roomNotifLevel)) who.prepend(el("option", { value: roomNotifLevel, selected: true }, T("Level {0}", roomNotifLevel)));
  // Who may write (announcement room) and invite: "events_default" and "invite" power levels
  const levelSelect = (label, current, choices) => {
    const sel = el("select", { "aria-label": label }, choices.map(([v, l]) => el("option", { value: v, selected: current === v }, l)));
    if (!choices.some(([v]) => v === current)) sel.prepend(el("option", { value: current, selected: true }, T("Level {0}", current)));
    return sel;
  };
  const writeLevel = pl.events_default ?? 0, inviteLevel = pl.invite ?? 0;
  const writers = levelSelect(T("Who can send messages"), writeLevel, [[0, T("Everyone")], [50, T("Moderators (announcements)")]]);
  const inviters = levelSelect(T("Who can invite"), inviteLevel, [[0, T("Everyone")], [50, T("Moderators")]]);
  // Access: who can join, publication in the directory, main address
  const canEditRule = room.currentState.maySendStateEvent("m.room.join_rules", me) && !isDM(room);
  const rule = room.getJoinRule();
  const ruleSel = el("select", { "aria-label": T("Who can join") },
    [["invite", T("Invited people only")], ["knock", T("Anyone can ask to join")], ["public", T("Anyone (public room)")]].map(([v, l]) => el("option", { value: v, selected: rule === v }, l)));
  if (!["invite", "knock", "public"].includes(rule)) ruleSel.prepend(el("option", { value: rule, selected: true }, T("Members of a space")));
  const published = el("input", { type: "checkbox", disabled: true });
  let wasPublished = false;
  client.getRoomDirectoryVisibility(room.roomId).then((r) => { wasPublished = r?.visibility === "public"; published.checked = wasPublished; published.disabled = false; }).catch(() => {});
  const currentAlias = room.getCanonicalAlias() || "";
  const canEditAlias = room.currentState.maySendStateEvent("m.room.canonical_alias", me) && !isDM(room);
  const alias = el("input", { value: currentAlias, placeholder: "#" + T("name") + ":" + client.getDomain(), "aria-label": T("Main address") });
  const ok = await modal(T("Edit room"), [el("label", {}, T("Name"), name), el("label", {}, T("Topic"), topic), el("label", {}, T("Avatar"), avatar),
    canEditLevels ? el("label", {}, T("Who can notify the whole room"), who, el("div", { class: "hint" }, T("@room, @all and @here notify every member."))) : null,
    canEditLevels ? el("label", {}, T("Who can send messages"), writers) : null,
    canEditLevels ? el("label", {}, T("Who can invite"), inviters) : null,
    canEditRule || canEditAlias ? el("h3", { class: "modal-sub" }, T("Access")) : null,
    canEditRule ? el("label", {}, T("Who can join"), ruleSel, el("div", { class: "hint" }, T("“Ask to join”: people send a request that moderators accept or decline."))) : null,
    canEditRule ? el("label", { class: "toggle-row" }, el("div", {}, T("Published in the room directory"), el("small", {}, T("Everyone on the server can find the room."))), published) : null,
    canEditAlias ? el("label", {}, T("Main address"), alias, el("div", { class: "hint" }, T("Lets people join with an address such as #team:server."))) : null],
  [[T("Cancel"), "secondary", null], [T("Save"), "primary", true]]);
  if (!ok) return;
  try {
    const levels = { notifications: +who.value, write: +writers.value, invite: +inviters.value };
    if (canEditLevels && (levels.notifications !== roomNotifLevel || levels.write !== writeLevel || levels.invite !== inviteLevel)) {
      const fresh = room.currentState.getStateEvents("m.room.power_levels", "")?.getContent() || {};
      await client.sendStateEvent(room.roomId, "m.room.power_levels", { ...fresh, events_default: levels.write, invite: levels.invite,
        notifications: { ...(fresh.notifications || {}), room: levels.notifications } }, "");
    }
    if (canEditRule && ruleSel.value !== rule && ["invite", "knock", "public"].includes(ruleSel.value)) await client.sendStateEvent(room.roomId, "m.room.join_rules", { join_rule: ruleSel.value }, "");
    if (canEditRule && !published.disabled && published.checked !== wasPublished) await client.setRoomDirectoryVisibility(room.roomId, published.checked ? "public" : "private");
    const wanted = normalizeRoomAddress(alias.value, client.getDomain());
    if (canEditAlias && alias.value.trim() && wanted !== currentAlias) {
      if (!/^#[^\s:]+:[^\s]+$/.test(wanted)) throw new Error(T("Invalid address: {0}", wanted));
      try { await client.createAlias(wanted, room.roomId); }
      catch (e) { if (e.errcode !== "M_ROOM_IN_USE" || (await client.getRoomIdForAlias(wanted).catch(() => ({})))?.room_id !== room.roomId) throw e; }
      const ca = room.currentState.getStateEvents("m.room.canonical_alias", "")?.getContent() || {};
      await client.sendStateEvent(room.roomId, "m.room.canonical_alias", { ...ca, alias: wanted }, "");
    }
    if (name.value !== room.name) await client.setRoomName(room.roomId, name.value);
    if (topic.value !== (room.currentState.getStateEvents("m.room.topic", "")?.getContent().topic || "")) await client.setRoomTopic(room.roomId, topic.value);
    if (avatar.files[0]) { const up = await client.uploadContent(avatar.files[0], { type: avatar.files[0].type }); await client.sendStateEvent(room.roomId, "m.room.avatar", { url: up.content_uri }, ""); }
    toast(T("Room updated"), "ok");
  } catch (e) { toast(e.data?.error || e.message, true); }
}

/** Export of the conversation: readable page (HTML) or data (JSON), loaded messages or the whole history. */
async function exportModal(room) {
  const c = roomClient(room);
  const format = el("select", { "aria-label": T("Format") }, el("option", { value: "html" }, T("Readable page (HTML)")), el("option", { value: "json" }, T("Data (JSON)")));
  const range = el("select", { "aria-label": T("Messages") }, el("option", { value: "loaded" }, T("Messages already loaded")), el("option", { value: "all" }, T("The whole history (may take a while)")));
  const encrypted = room.hasEncryptionStateEvent();
  const ok = await modal(T("Export the conversation"), [el("label", {}, T("Format"), format), el("label", {}, T("Messages"), range),
    encrypted ? el("p", { class: "hint warn" }, T("This room is encrypted: the file will contain its messages in clear text. Keep it in a safe place.")) : null],
  [[T("Cancel"), "secondary", null], [T("Export"), "primary", true]]);
  if (!ok) return;
  const t = toast(T("Preparing the export…"), "", null, 600000);
  try {
    if (range.value === "all") {
      // whole history: older messages loaded page by page (20,000 events at most)
      const tl = room.getLiveTimeline();
      for (let i = 0; i < 200 && tl.getPaginationToken(sdk.EventTimeline.BACKWARDS) && room.getLiveTimeline().getEvents().length < 20000; i++) {
        if (!(await c.paginateEventTimeline(room.getLiveTimeline(), { backwards: true, limit: 100 }))) break;
      }
    }
    const events = allLoadedEvents(room).filter((e) => !e.isRedacted() && !e.isDecryptionFailure() && e.getType() !== "m.room.encrypted")
      .sort((a, b) => a.getTs() - b.getTs());
    const now = new Date();
    let data, mime, ext;
    if (format.value === "json") {
      data = exportJson({ roomId: room.roomId, room: roomName(room), encrypted, exportedAtTs: +now, exportedBy: c.getUserId() },
        events.map((e) => ({ event_id: e.getId(), sender: e.getSender(), origin_server_ts: e.getTs(), type: e.getType(), content: e.getContent(),
          ...(e.threadRootId && e.threadRootId !== e.getId() ? { thread_root: e.threadRootId } : {}) })));
      mime = "application/json"; ext = "json";
    } else {
      const items = events.map((e) => {
        const ct = e.getContent();
        const media = ["m.image", "m.video", "m.audio", "m.file"].includes(ct.msgtype) || e.getType() === "m.sticker";
        return { id: e.getId(), sender: e.getSender(), senderName: e.sender?.name || e.getSender(), ts: e.getTs(),
          time: new Date(e.getTs()).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }),
          day: new Date(e.getTs()).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
          ...(media ? { text: eventPreviewText(e), attachment: ct.body || ct.filename || "" }
            : ct.format === "org.matrix.custom.html" && ct.formatted_body ? { html: sanitizeMessageHtml(ct.formatted_body).replace(/<img\b[^>]*>/gi, "") } : { text: eventPreviewText(e) }),
          thread: !!(e.threadRootId && e.threadRootId !== e.getId()), edited: !!e.replacingEventId() };
      });
      data = exportHtml({ room: roomName(room), encrypted, lang: getLanguage(), labels: { inThread: T("in a thread"), edited: T("(edited)"),
        summary: tp(items.length, "{0} message, exported on {1} by {2}", "{0} messages, exported on {1} by {2}", now.toLocaleString(locale()), c.getUserId()),
        encrypted: T("This conversation is end-to-end encrypted: this file contains its messages in clear text.") } }, items);
      mime = "text/html"; ext = "html";
    }
    const url = URL.createObjectURL(new Blob([data], { type: mime + ";charset=utf-8" }));
    const a = el("a", { href: url, download: exportFileName(roomName(room), now, ext) });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(tp(events.length, "{0} message exported", "{0} messages exported"), "ok");
  } catch (e) { toast(T("Export failed: {0}", e.data?.error || e.message), true); }
  finally { t.remove(); }
}

async function directoryModal() {
  if (!(await pickAccount(T("Directory: from which account?")))) return;
  let tab = "rooms";
  const q = el("input", { placeholder: T("Search") });
  const tabs = el("div", { style: { display: "flex", gap: "8px", marginBottom: "8px" } });
  const list = el("div", { style: { marginTop: "8px", minHeight: "300px" } });
  const renderTabs = () => tabs.replaceChildren(...[["rooms", T("Rooms")], ["users", T("Users")]].map(([k, l]) => el("button", { class: "btn small " + (tab === k ? "primary" : "secondary"), onclick: () => { tab = k; renderTabs(); load(); } }, l)));
  const load = async () => {
    list.replaceChildren(el("div", { class: "tl-info" }, T("Loading…")));
    try {
      if (tab === "rooms") {
        const r = await client.publicRooms({ limit: 40, filter: { generic_search_term: q.value.trim() } });
        list.innerHTML = "";
        for (const pr of r.chunk) {
          const joined = client.getRoom(pr.room_id)?.getMyMembership() === "join";
          const knock = !joined && pr.join_rule === "knock";
          list.append(el("div", { class: "dir-row" }, avatarEl(pr.room_id, pr.name || pr.canonical_alias || "?", pr.avatar_url, 36),
            el("div", { class: "mn" }, el("div", {}, pr.name || pr.canonical_alias || pr.room_id), el("div", {}, tp(pr.num_joined_members, "{0} member{1}", "{0} members{1}", pr.topic ? " · " + pr.topic : ""))),
            el("button", { class: "btn small " + (joined ? "secondary" : "primary"), onclick: () => { closeTopModal(); joined ? openRoom(pr.room_id, true, activeAcc?.rec.id) : knock ? askToJoin(pr.room_id) : joinAndOpen(pr.canonical_alias || pr.room_id); } },
              joined ? T("Open") : knock ? T("Ask to join") : T("Join"))));
        }
        if (!r.chunk.length) list.innerHTML = T("<div class='empty'>No public room found.</div>");
      } else {
        if (q.value.trim().length < 2) { list.innerHTML = T("<div class='empty'>Type at least 2 characters.</div>"); return; }
        const r = await client.searchUserDirectory({ term: q.value.trim(), limit: 30 });
        list.innerHTML = "";
        for (const u of r.results) list.append(el("div", { class: "dir-row" }, avatarEl(u.user_id, u.display_name || u.user_id, u.avatar_url, 36),
          el("div", { class: "mn" }, el("div", {}, u.display_name || u.user_id), el("div", {}, u.user_id)),
          u.user_id !== me ? el("button", { class: "btn small primary", onclick: () => { closeTopModal(); startDM([u.user_id]); } }, T("Message")) : null));
        if (!r.results.length) list.innerHTML = T("<div class='empty'>No user found.</div>");
      }
    } catch (e) { list.innerHTML = `<div class="error">${esc(e.data?.error || e.message)}</div>`; }
  };
  let t;
  q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 350); });
  renderTabs();
  load();
  modal(T("Directory"), [tabs, q, list], [], { wide: true });
}

async function joinModal() {
  if (!(await pickAccount(T("Join a room: with which account?")))) return;
  const inp = el("input", { placeholder: T("#room:server") });
  const v = await modal(T("Join a room"), el("label", {}, T("Room address"), inp), [[T("Cancel"), "secondary", null], [T("Join"), "primary", () => inp.value]]);
  if (v) joinAndOpen(v);
}

// ======================================================================
//  Account and preferences
// ======================================================================
async function profileModal() {
  const u = client.getUser(me);
  const name = el("input", { value: u?.displayName || "" });
  const status = el("input", { value: localStorage.getItem("pticha.statusMsg") || "", placeholder: T("E.g. In a meeting until 3 pm") });
  const avatar = el("input", { type: "file", accept: "image/*" });
  const ok = await modal(T("My account"), [
    el("div", { class: "info-center" }, avatarEl(me, u?.displayName, u?.avatarUrl, 120), el("p", { class: "hint" }, me)),
    el("label", {}, T("Display name"), name), el("label", {}, T("Status message"), status), el("label", {}, T("Change avatar"), avatar),
  ], [[T("Cancel"), "secondary", null], [T("Save"), "primary", true]]);
  if (!ok) return;
  try {
    if (name.value !== (u?.displayName || "")) await client.setDisplayName(name.value);
    if (avatar.files[0]) { const up = await client.uploadContent(avatar.files[0], { type: avatar.files[0].type }); await client.setAvatarUrl(up.content_uri); }
    localStorage.setItem("pticha.statusMsg", status.value);
    await setPresence(localStorage.getItem("pticha.presence") || "online");
    toast(T("Profile saved"), "ok");
  } catch (e) { toast(e.data?.error || e.message, true); }
}

// ----- Theme: sync with the Matrix profile (account data) -----
let themeSaveTimer = null;
onThemeChange((t) => {
  clearTimeout(themeSaveTimer);
  themeSaveTimer = setTimeout(() => accounts.forEach((a) => a.client?.setAccountData(THEME_EVENT, t).catch((e) => console.warn("theme", e))), 800);
});
/** Applies the theme saved in the profile (at start-up, or when it changed on another device). */
function syncThemeFromProfile() {
  const remote = accounts[0]?.client?.getAccountData(THEME_EVENT)?.getContent();
  if (remote && !sameTheme(remote, getTheme())) applyTheme(normalize(remote), { silent: true });
}

function appearanceSection() {
  const box = el("div", { class: "appearance" });
  const render = () => {
    const cur = getTheme();
    box.replaceChildren(
      el("div", { class: "seg" }, [["light", T("Light")], ["dark", T("Dark")], ["system", T("Automatic")]].map(([m, label]) =>
        el("button", { type: "button", class: cur.mode === m ? "on" : "", onclick: () => { applyTheme({ ...getTheme(), mode: m }); render(); } }, label))),
      el("div", { class: "hint", style: { margin: "6px 0 4px" } }, T("“Automatic” follows the system's light / dark setting.")),
      ...[...ZONES.map(([key, label, varName]) => [key, label, varName, false]), ["accent", T("Accent colour"), "--primary", true]].map(([key, label, varName, isAccent]) => {
        const custom = isAccent ? cur.accent : cur.colors[key];
        const input = el("input", { type: "color", value: custom || cssColor(varName), "aria-label": label });
        input.addEventListener("input", () => {
          const next = getTheme();
          if (isAccent) next.accent = input.value; else next.colors[key] = input.value;
          applyTheme(next);
        });
        input.addEventListener("change", render);
        return el("div", { class: "color-row" }, el("span", {}, label, custom ? el("small", {}, T(" custom")) : el("small", {}, T(" default"))), input,
          el("button", { type: "button", class: "btn small secondary", disabled: !custom, onclick: () => {
            const next = getTheme();
            if (isAccent) next.accent = ""; else delete next.colors[key];
            applyTheme(next); render();
          } }, T("Default")));
      }),
      el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "8px", gap: "12px" } },
        el("span", { class: "hint", style: { margin: 0 } }, T("Saved to your profile: your settings follow you on your other devices.")),
        el("button", { type: "button", class: "btn small secondary", onclick: () => { applyTheme({ ...DEFAULT_THEME, mode: getTheme().mode }); render(); } }, T("Reset all"))),
    );
  };
  render();
  return [el("label", { style: { marginTop: 0 } }, T("Appearance")), box];
}

// ----- Administration (server administrators) -----
// Classic Synapse: the account's token is checked against the admin API at start-up.
// Native OIDC (Matrix Authentication Service): the normal token never has the admin scope; "Administration"
// asks the identity provider for a separate token with the "urn:synapse:admin:*" scope, kept in memory only
// and revoked when leaving admin mode (least privilege).
const isOidcAccount = (acc) => !!acc.session?.oauthClientId;
const adminPossible = (acc) => acc.serverAdmin === true || isOidcAccount(acc);
async function checkServerAdmin(acc) {
  if (isOidcAccount(acc)) return;
  try { acc.serverAdmin = await new AdminApi(acc.client.baseUrl, acc.client.getAccessToken()).isAdmin(acc.me); }
  catch { acc.serverAdmin = false; }
  dbg.log("info", "admin", `${accLabel(acc)}: server administrator: ${acc.serverAdmin ? "yes" : "no"}`);
}
async function openAdministration() {
  const candidates = accounts.filter(adminPossible);
  let acc = candidates[0];
  if (candidates.length > 1) {
    acc = await new Promise((resolve) => {
      const list = el("div", { class: "acc-pick" }, candidates.map((a) => el("button", { type: "button", class: "acc-opt", style: { "--acc": a.rec.color }, onclick: () => { closeTopModal(); resolve(a); } },
        el("span", {}, el("b", {}, accLabel(a)), el("small", {}, a.me)))));
      modal(T("Administration: which account?"), list, [[T("Cancel"), "secondary", null]]).then(() => resolve(null));
    });
    if (!acc) return;
  }
  try {
    if (!isOidcAccount(acc)) {
      return openAdminPanel({ api: new AdminApi(acc.client.baseUrl, acc.client.getAccessToken()), me: acc.me });
    }
    if (!acc.adminMode) await startAdminMode(acc);
    if (acc.adminMode) openAdminPanel({ api: acc.adminMode.api, mas: acc.adminMode.mas, me: acc.me, onLeave: () => leaveAdminMode(acc) });
  } catch (e) { dbg.log("error", "admin", e); toast(e.message || String(e), true); }
}
async function startAdminMode(acc) {
  const go = await modal(T("Administrator mode"), [
    el("p", {}, T("Administration needs a separate authorisation from your identity provider, with the server administration rights.")),
    el("p", { class: "hint" }, T("Only server administrators get it. It is kept in memory until you leave admin mode or quit pticha.")),
  ], [[T("Cancel"), "secondary", false], [T("Continue"), "primary", true]]);
  if (!go) return;
  const meta = await acc.client.getAuthMetadata();
  const oauth = new sdk.OAuth2(meta, { clientId: acc.session.oauthClientId });
  const state = crypto.randomUUID();
  const deviceId = "ADMIN" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join("").toUpperCase();
  // Synapse admin API + MAS admin API (accounts, sessions, e-mails, registration tokens are managed by MAS)
  const scope = `urn:matrix:client:api:* urn:matrix:client:device:${deviceId} urn:synapse:admin:* urn:mas:admin`;
  const { params, redirectUri } = await browserAuth(OAUTH_REDIRECT_PATH, (redirect) => oauth.generateAuthorizationCodeGrantUrl(state, redirect, "query", undefined, scope));
  if (!params) return;
  if (params.error) throw new Error(params.error === "access_denied" || params.error === "invalid_scope" ? T("This account is not a server administrator.") : params.error_description || params.error);
  if (params.state !== state) throw new Error(T("Unexpected authentication response (state)."));
  const tokens = await oauth.completeAuthorizationCodeGrant(params.code, redirectUri);
  let refreshToken = tokens.refresh_token, renewing = null;
  // one renewal shared by both APIs (the token is the same)
  const refresh = () => (renewing ||= oauth.performRefreshTokenGrant(refreshToken).then((t) => {
    refreshToken = t.refresh_token || refreshToken;
    api.token = t.access_token;
    if (masApi) masApi.token = t.access_token;
    return t.access_token;
  }).finally(() => { renewing = null; }));
  const api = new AdminApi(acc.client.baseUrl, tokens.access_token, undefined, refresh);
  let masApi = new MasAdminApi(meta.issuer, tokens.access_token, undefined, refresh);
  if (!(await masApi.version().then(() => true, () => false))) masApi = null;    // MAS admin scope not granted
  dbg.log("info", "admin", `${accLabel(acc)}: MAS admin API ${masApi ? "available" : "not available"}`);
  if (!(await api.isAdmin(acc.me).catch(() => false))) {
    await oauth.revokeToken(tokens.access_token, "access_token").catch(() => {});
    throw new Error(T("This account is not a server administrator."));
  }
  acc.adminMode = { api, mas: masApi, oauth };
  dbg.log("info", "admin", `${accLabel(acc)}: admin mode on`);
}
async function leaveAdminMode(acc) {
  const m = acc.adminMode;
  acc.adminMode = null;
  if (m) await m.oauth.revokeToken(m.api.token, "access_token").catch(() => {});
  dbg.log("info", "admin", `${accLabel(acc)}: admin mode off`);
  toast(T("Admin mode off."), "ok");
}

// ----- Debug log (debug mode) -----
function debugLogModal() {
  const level = el("select", { "aria-label": T("Level") },
    el("option", { value: "info" }, T("Everything")), el("option", { value: "warn" }, T("Warnings and errors")), el("option", { value: "error" }, T("Errors only")));
  const box = el("pre", { class: "debug-log", tabindex: "0", "aria-live": "polite" });
  const rank = { info: 0, warn: 1, error: 2 };
  const line = (e) => el("div", { class: "dl " + e.level }, `${new Date(e.ts).toLocaleTimeString(locale())} ${e.level.toUpperCase().padEnd(5)} [${e.source}] ${e.text}`);
  const render = () => { box.replaceChildren(...dbg.getEntries().filter((e) => rank[e.level] >= rank[level.value]).map(line)); box.scrollTop = box.scrollHeight; };
  level.addEventListener("change", render);
  const stop = dbg.subscribe((e) => {
    if (rank[e.level] < rank[level.value]) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.append(line(e));
    if (atEnd) box.scrollTop = box.scrollHeight;
  });
  const header = () => [`pticha ${appVersion || ""} · ${navigator.userAgent}`, ...accounts.map((a) => `${accLabel(a)}: ${a.me} · sync ${a.syncState || "—"}`)].join("\n");
  render();
  modal(T("Debug log"), [
    el("div", { class: "adm-bar" }, level,
      el("button", { class: "btn small secondary", onclick: async () => { await navigator.clipboard.writeText(dbg.exportText(dbg.getEntries(), header())); toast(T("Log copied."), "ok"); } }, T("Copy")),
      el("button", { class: "btn small secondary", onclick: () => {
        const a = el("a", { href: URL.createObjectURL(new Blob([dbg.exportText(dbg.getEntries(), header())], { type: "text/plain" })), download: `pticha-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt` });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } }, T("Save")),
      el("button", { class: "btn small secondary", onclick: () => { dbg.clear(); render(); } }, T("Clear"))),
    el("p", { class: "hint" }, T("Recent events of pticha, kept in memory only. Tokens and passwords are hidden; message contents are never logged.")),
    box,
  ], [[T("Close"), "secondary", null]], { wide: true }).then(stop);
}

// ----- Notifications turned off for the whole account on the server -----
// Push rule ".m.rule.master" enabled (e.g. "notifications for this account" turned off in another client):
// the server then counts no unread message and asks for no notification, in every client.
const serverNotificationsOff = (acc) => !!acc.client.pushRules?.global?.override?.find((r) => r.rule_id === ".m.rule.master")?.enabled;
async function enableServerNotifications(acc) {
  try {
    await acc.client.setPushRuleEnabled("global", "override", ".m.rule.master", false);
    acc.client.pushRules = await acc.client.getPushRules();
    toast(T("Notifications turned back on for {0}.", accLabel(acc)), "ok");
    scheduleRoomList();
    return true;
  } catch (e) { toast(e.data?.error || e.message, true); return false; }
}
/** At start-up (once per account and session): warns when the account's notifications are off on the server. */
async function checkServerNotifications(acc) {
  if (acc.notifOffWarned || !serverNotificationsOff(acc)) return;
  acc.notifOffWarned = true;
  const yes = await modal(T("Notifications turned off"), [
    el("p", {}, T("Notifications are turned off on the server for the account {0}: no unread counter and no notification, in pticha as in every other application.", acc.me)),
    el("p", { class: "hint" }, T("This setting is usually changed in another application (\"notifications for this account\").")),
  ], [[T("Later"), "secondary", false], [T("Turn back on"), "primary", true]]);
  if (yes) await enableServerNotifications(acc);
}
// ----- Account notification level: every message, or mentions only (push rules of the account) -----
const MESSAGE_RULES = [".m.rule.message", ".m.rule.encrypted", ".m.rule.room_one_to_one", ".m.rule.encrypted_room_one_to_one"];
function accountNotifLevel(acc) {
  const rules = acc.client.pushRules?.global?.underride || [];
  const on = MESSAGE_RULES.map((id) => rules.find((r) => r.rule_id === id)).filter(Boolean).map((r) => r.enabled !== false && r.actions?.includes("notify"));
  return !on.length || on.every(Boolean) ? "all" : on.some(Boolean) ? "custom" : "mentions";
}
async function setAccountNotifLevel(acc, level) {
  try {
    for (const id of MESSAGE_RULES) {
      const actions = level === "all" ? ["notify", ...(id.includes("one_to_one") ? [{ set_tweak: "sound", value: "default" }] : [])] : [];
      try {
        await acc.client.setPushRuleActions("global", "underride", id, actions);
        if (level === "all") await acc.client.setPushRuleEnabled("global", "underride", id, true);
      } catch (e) { if (e.errcode !== "M_NOT_FOUND") throw e; }     // rule unknown to this server
    }
    acc.client.pushRules = await acc.client.getPushRules();
    toast(T("Notification setting saved."), "ok");
    scheduleRoomList();
  } catch (e) { toast(e.data?.error || e.message, true); }
}
function accountNotifSection() {
  return accounts.map((acc) => {
    const level = accountNotifLevel(acc);
    const sel = el("select", { "aria-label": multi() ? T("Notifications for {0}", accLabel(acc)) : T("Notifications for this account") },
      el("option", { value: "all" }, T("Every message")), el("option", { value: "mentions" }, T("Mentions only")),
      level === "custom" ? el("option", { value: "custom", disabled: true }, T("Custom (set in another application)")) : null);
    sel.value = level;
    sel.addEventListener("change", () => setAccountNotifLevel(acc, sel.value));
    return el("label", {}, multi() ? T("Notifications for {0}", accLabel(acc)) : T("Notifications for this account"), sel,
      el("div", { class: "hint" }, T("Stored on the server: also applies to your other applications. Rooms can be set separately.")));
  });
}
/** Preferences: one warning per account whose notifications are off on the server. */
function serverNotificationsSection() {
  return accounts.filter(serverNotificationsOff).map((acc) => {
    const box = el("div", { class: "server-notif-off" },
      el("div", {}, el("b", {}, T("Notifications turned off on the server")), el("small", {}, T("Account {0}: no unread counter and no notification.", acc.me))));
    box.append(el("button", { class: "btn small primary", onclick: async (e) => { e.currentTarget.disabled = true; if (await enableServerNotifications(acc)) box.remove(); else e.currentTarget.disabled = false; } }, T("Turn back on")));
    return box;
  });
}
async function prefsModal() {
  const row = (key, title, desc, onChange) => {
    const cb = el("input", { type: "checkbox", checked: !!prefs[key] });
    cb.addEventListener("change", () => { prefs[key] = cb.checked; savePrefs(); onChange?.(); if (key === "closeToTray") window.desktop?.setCloseToTray?.(cb.checked); if (key === "notifications" && cb.checked && Notification.permission === "default") Notification.requestPermission(); scheduleTimeline(); });
    return el("label", { class: "toggle-row", style: { marginTop: 0 } }, el("div", {}, title, el("small", {}, desc)), cb);
  };
  const enterSel = el("select", {}, el("option", { value: "1" }, T("Enter sends, Shift+Enter = new line")), el("option", { value: "0" }, T("{0}+Enter sends, Enter = new line", MOD)));
  enterSel.value = prefs.sendOnEnter ? "1" : "0";
  enterSel.addEventListener("change", () => { prefs.sendOnEnter = enterSel.value === "1"; savePrefs(); });
  await modal(T("Preferences"), [
    languageRow(),
    ...appearanceSection(),
    el("label", {}, T("Sending messages"), enterSel),
    ...serverNotificationsSection(),
    ...accountNotifSection(),
    row("notifications", T("Desktop notifications"), T("Show a notification for new messages.")),
    window.desktop?.platform === "darwin" ? null : row("quickReply", T("Notifications with quick reply"),
      T("pticha shows its own notification, bottom right, to reply or mark as read without opening pticha. It does not follow the system's do-not-disturb mode (pticha's \"Busy\" status and quiet hours apply).")),
    row("sound", T("Notification sound"), T("Play a sound when a message arrives.")),
    row("emoticons", T("Turn emoticons into emojis"), T(":) becomes 🙂, ;) 😉, :D 😀, <3 ❤️… when the message is sent (not in code).")),
    row("urlPreviews", T("Link previews"), T("Only in unencrypted rooms.")),
    row("spacesBar", T("Spaces bar"), T("Bar of spaces on the left of the conversation list. Hidden: every conversation is shown."), () => renderRoomList()),
    adminPolicies.updateCheck === false
      ? el("label", { class: "toggle-row disabled", style: { marginTop: 0 } }, el("div", {}, T("Tell me when a new version is available"), el("small", {}, T("Turned off by your administrator."))),
        el("input", { type: "checkbox", disabled: true, checked: false }))
      : row("updateCheck", T("Tell me when a new version is available"), T("pticha reads the number of the latest version on GitHub at start-up and every 6 hours. Nothing is downloaded or installed by itself."), checkUpdate),
    row("showJoinLeave", T("Join and leave messages"), T("Show “joined / left the room”.")),
    accessibilitySection(),
    quietHoursSection(),
    autostartRow(),
    row("debug", T("Debug mode"), T("Adds \"Debug log\" to the account menu: recent events of pticha, to help solve a problem.")),
    ...(window.desktop?.platform === "darwin" ? [] : [row("closeToTray", T("Keep pticha running when closed"),
      T("Closing the window puts it in the notification area (bottom right on Windows); pticha keeps receiving messages."))]),
  ], [[T("About pticha"), "secondary", () => { aboutModal(); return KEEP; }], [T("Close"), "primary", null]]);
}

// ======================================================================
//  Accessibility: interface size, density, high contrast, animations
// ======================================================================
const UI_SCALES = [80, 90, 100, 110, 125, 150];
function applyAccessibility() {
  const root = document.documentElement;
  root.dataset.contrast = prefs.highContrast ? "high" : "";
  root.dataset.density = prefs.density === "compact" ? "compact" : "";
  root.dataset.motion = prefs.reduceMotion ? "reduce" : "";
  window.desktop?.setZoom?.((UI_SCALES.includes(+prefs.uiScale) ? +prefs.uiScale : 100) / 100);
}
function setScale(step) {
  const i = UI_SCALES.indexOf(+prefs.uiScale);
  prefs.uiScale = step === 0 ? 100 : UI_SCALES[Math.max(0, Math.min(UI_SCALES.length - 1, (i < 0 ? 2 : i) + step))];
  savePrefs(); applyAccessibility();
  toast(T("Interface size: {0}%", prefs.uiScale));
}
applyAccessibility();
function accessibilitySection() {
  const scale = el("select", { "aria-label": T("Interface size") }, ...UI_SCALES.map((v) => el("option", { value: v, selected: +prefs.uiScale === v }, v + " %")));
  scale.addEventListener("change", () => { prefs.uiScale = +scale.value; savePrefs(); applyAccessibility(); });
  const density = el("select", { "aria-label": T("Message density") }, el("option", { value: "comfortable" }, T("Comfortable")), el("option", { value: "compact" }, T("Compact")));
  density.value = prefs.density;
  density.addEventListener("change", () => { prefs.density = density.value; savePrefs(); applyAccessibility(); });
  const box = (key, title, desc) => {
    const cb = el("input", { type: "checkbox", checked: !!prefs[key], "aria-label": title });
    cb.addEventListener("change", () => { prefs[key] = cb.checked; savePrefs(); applyAccessibility(); });
    return el("label", { class: "toggle-row", style: { marginTop: 0 } }, el("div", {}, title, el("small", {}, desc)), cb);
  };
  return el("div", { class: "a11y" },
    el("label", {}, T("Interface size ({0}+= / {1}+- / {2}+0)", MOD, MOD, MOD), scale),
    el("label", {}, T("Message density"), density),
    box("highContrast", T("High contrast"), T("Stronger text and borders, underlined links, highly visible keyboard focus.")),
    box("reduceMotion", T("Reduce animations"), T("Removes transitions and animated scrolling.")));
}

/** Preferences: interface language (reloads the window). */
function languageRow() {
  const sel = el("select", { "aria-label": T("Interface language") },
    ...LANGUAGES.map(([k, label]) => el("option", { value: k, lang: k === "auto" ? null : k }, k === "auto" ? T("Automatic (system language)") : label)));
  sel.value = localStorage.getItem("pticha.lang") || "auto";
  sel.addEventListener("change", async () => {
    setLanguagePref(sel.value);
    window.desktop?.setLanguage?.(getLanguage());
    saveDrafts();
    await persistDrafts();
    location.reload();
  });
  return el("label", {}, T("Interface language"), sel);
}

/** Preferences: start with the computer (state read from the system, off by default). */
function autostartRow() {
  if (!window.desktop?.getAutostart) return null;
  const cb = el("input", { type: "checkbox", disabled: true, "aria-label": T("Start pticha when the computer starts") });
  window.desktop.getAutostart().then((v) => { cb.checked = !!v; cb.disabled = false; }).catch(() => {});
  cb.addEventListener("change", async () => {
    try { cb.checked = !!(await window.desktop.setAutostart(cb.checked)); }
    catch (e) { cb.checked = !cb.checked; toast(T("Could not change the setting: ") + e.message, true); }
  });
  return el("label", { class: "toggle-row", style: { marginTop: 0 } }, el("div", {}, T("Start pticha when the computer starts"),
    el("small", {}, T("pticha starts minimised in the notification area and receives your messages as soon as you log in."))), cb);
}

/** Preferences: scheduled "do not disturb" (automatic switch to "Busy"). */
function quietHoursSection() {
  const q = { ...DEFAULT_PREFS.quietHours, ...prefs.quietHours };
  const save = () => { prefs.quietHours = { ...q }; savePrefs(); statusTick(); };
  const on = el("input", { type: "checkbox", checked: q.enabled, "aria-label": T("Enable quiet hours") });
  const start = el("input", { type: "time", value: q.start, "aria-label": T("Start") });
  const end = el("input", { type: "time", value: q.end, "aria-label": T("End") });
  const we = el("input", { type: "checkbox", checked: q.weekend });
  // day names in the interface language (1 November 2026 is a Sunday)
  const dayName = (d, style) => new Date(2026, 10, 1 + d).toLocaleDateString(locale(), { weekday: style });
  const dayNames = [1, 2, 3, 4, 5, 6, 0].map((d) => [d, dayName(d, "narrow")]);
  const full = [0, 1, 2, 3, 4, 5, 6].map((d) => dayName(d, "long"));
  const days = dayNames.map(([d, l]) => {
    const cb = el("input", { type: "checkbox", checked: q.days.includes(d), "aria-label": full[d] });
    cb.addEventListener("change", () => { q.days = cb.checked ? [...new Set([...q.days, d])] : q.days.filter((x) => x !== d); save(); });
    return el("label", { class: "day-chip", title: full[d] }, cb, l);
  });
  on.addEventListener("change", () => { q.enabled = on.checked; save(); });
  start.addEventListener("change", () => { if (start.value) { q.start = start.value; save(); } });
  end.addEventListener("change", () => { if (end.value) { q.end = end.value; save(); } });
  we.addEventListener("change", () => { q.weekend = we.checked; save(); });
  return el("div", { class: "quiet-hours" },
    el("label", { class: "toggle-row", style: { marginTop: 0 } }, el("div", {}, T("Scheduled do not disturb"),
      el("small", {}, T("Automatically switches to “Busy” (only direct messages and mentions notify you), then returns to the previous status."))), on),
    el("div", { class: "qh-row" }, T("From "), start, T(" to "), end, el("span", { class: "qh-days" }, ...days)),
    el("label", { class: "qh-row" }, we, T(" The whole weekend")));
}

// ----- What's new (notable changes, once after an update) -----
let whatsNewShown = false;
/** After an update: the notable changes of the new versions, once (not for a new user: the welcome guide comes first). */
async function whatsNewOnStart() {
  if (whatsNewShown || welcomeOpen) return;
  if (!appVersion) appVersion = String(await window.desktop?.appVersion?.().catch(() => "") || "");
  const last = localStorage.getItem("pticha.lastVersion");
  const { notes, remember } = startupNotes(last, appVersion, true);
  if (remember) localStorage.setItem("pticha.lastVersion", remember);
  whatsNewShown = true;
  if (notes.length && !document.querySelector(".modal")) whatsNewModal(notes);
}
/** notes: [{ version, items }], newest first. */
function whatsNewModal(notes) {
  if (!notes.length) return toast(T("No notable change to show for this version."));
  const body = el("div", { class: "whats-new" }, ...notes.flatMap(({ version, items }) => [
    el("h3", {}, T("Version {0}", version)),
    el("ul", {}, ...items.map((t) => el("li", {}, t)))]));
  modal(T("What's new in pticha {0}", notes[0].version), [body],
    [[T("All changes"), "secondary", () => { window.desktop?.openChangelog?.(); return KEEP; }], [T("Close"), "primary", null]]);
}

async function aboutModal() {
  let lic = "";
  try { lic = await (await fetch("THIRD_PARTY_LICENSES.txt")).text(); } catch {}
  modal(T("About pticha"), [
    el("div", { class: "info-center" }, el("img", { src: "icon.png", width: 72, height: 72, alt: "" }), el("h3", {}, T("pticha")), el("div", { class: "sub about-version" }, T("Version ") + (appVersion || T("unknown"))), el("div", { class: "sub" }, T("Messaging client for the open Matrix protocol"))),
    el("label", {}, T("Third-party licences")),
    el("pre", { style: { whiteSpace: "pre-wrap", fontSize: "11px", maxHeight: "40vh", overflow: "auto", background: "var(--bg-soft)", padding: "12px", borderRadius: "4px", fontFamily: "var(--mono)" } }, lic || T("Unavailable")),
  ], [[T("Close"), "primary", null]], { wide: true });
}

// ======================================================================
//  Security: recovery key, devices, verification
// ======================================================================
async function checkCryptoStatus(acc = activeAcc) {
  const c = acc?.client.getCrypto();
  if (!c) return;
  try {
    const st = await c.getDeviceVerificationStatus(acc.me, acc.client.getDeviceId());
    if ((await c.userHasCrossSigningKeys()) && !st?.crossSigningVerified && !localStorage.getItem(acc.rec.nagKey)) {
      localStorage.setItem(acc.rec.nagKey, "1");
      toast(multi() ? T("Verify this device for the account {0} to access your encrypted messages.", accLabel(acc)) : T("Verify this device to access your encrypted messages."), "",
        [T("Verify"), () => { useAccount(acc); securityModal(); }]);
    }
  } catch {}
}

// ======================================================================
//  Welcome guide (first sign-in of an account)
// ======================================================================
const WELCOME_EVENT = "io.github.piquebou.pticha.welcome";
let welcomeOpen = false;
async function welcomeWizard(acc = activeAcc) {
  if (welcomeOpen || !acc?.client) return;
  welcomeOpen = true;
  // a new user starts with this version: its "What's new" is not shown at the next start
  if (appVersion && !localStorage.getItem("pticha.lastVersion")) localStorage.setItem("pticha.lastVersion", appVersion);
  const c = acc.client;
  const done = () => c.setAccountData(WELCOME_EVENT, { done: true, version: 1, at: Date.now() }).catch(() => {});
  // Account security state (recovery key / key backup)
  let backup = null, ready = false;
  try { backup = await c.getCrypto()?.getActiveSessionBackupVersion(); } catch {}
  try { ready = !!(await c.getCrypto()?.isCrossSigningReady()); } catch {}
  const row = (a, b) => el("tr", {}, el("td", {}, a), el("td", {}, b));
  const pages = [
    [T("Welcome to pticha"), [
      el("p", {}, T("pticha is your team messaging app, built on the open Matrix protocol. If you come from another team messaging app, you will feel at home:")),
      el("table", { class: "welcome-map" }, el("tbody", {},
        row(T("Public channels"), el("span", {}, el("b", {}, T("Rooms")), T(" (public or private)"))),
        row(T("Private groups"), el("span", {}, el("b", {}, T("Rooms")), T(" (padlock: end-to-end encrypted)"))),
        row(T("Teams"), el("b", {}, T("Spaces"))),
        row(T("Private messages"), el("b", {}, T("Direct messages"))),
        row(T("Threads"), el("b", {}, T("Threads"))),
        row("@all / @here", el("span", {}, el("b", {}, T("@all")), ", ", el("b", {}, T("@here")), T(": the whole room")))))]],
    [T("The essentials"), [
      el("table", { class: "shortcuts" }, el("tbody", {}, ...SHORTCUTS.filter((_, i) => [0, 1, 2, 3, 5, SHORTCUTS.length - 1].includes(i))
        .map(([k, d]) => el("tr", {}, el("td", {}, ...keysNodes(k)), el("td", {}, d))))),
      el("p", {}, T("Formatting: "), el("code", {}, T("*bold*")), " ", el("code", {}, T("_italic_")), " ", el("code", {}, T("~strikethrough~")), " ", el("code", {}, T("`code`")), T(" and blocks "), el("code", {}, "```"), ".")]],
    [T("Your messages are protected"), () => [
      el("p", {}, T("Direct messages and private rooms are end-to-end encrypted: only participants can read them.")),
      el("p", {}, T("The "), el("b", {}, T("recovery key")), T(" lets you read your encrypted messages on a new device. Keep it somewhere safe.")),
      el("div", { class: "welcome-status " + (backup && ready ? "ok" : "todo") }, backup && ready ? T("✓ Recovery key set up for this account.") : T("⚠ Recovery key not set up yet.")),
      backup && ready ? null : el("button", { class: "btn secondary", onclick: async () => {
        // the security dialog closes itself once done: this step then shows that the key is set up
        if (await securityModal()) { backup = backup || true; ready = true; show(); next.focus(); }
      } }, T("Set up now"))]],
    [T("Notifications and availability"), [
      el("p", {}, T("“Busy” status: only direct messages and mentions notify you. Scheduled do not disturb (evenings, weekends) is set in Preferences.")),
      window.desktop?.platform === "darwin" ? null : el("p", {}, T("Closing the window puts pticha next to the clock: you keep receiving your messages.")),
      el("p", {}, T("You can see this guide again at any time: your account menu → “Welcome guide”.")),
      el("button", { class: "btn secondary", onclick: () => prefsModal() }, T("Open preferences"))]],
  ];
  let i = 0;
  const body = el("div", { class: "welcome" });
  const show = () => {
    const [title, content] = pages[i];
    const nodes = typeof content === "function" ? content() : content;
    body.replaceChildren(el("div", { class: "welcome-steps", "aria-label": T("Step {0} of {1}", i + 1, pages.length) },
      ...pages.map((_, k) => el("span", { class: "dot" + (k === i ? " on" : "") }))), el("h3", {}, title), ...nodes.filter(Boolean));
    hydrateIcons(body);
    prev.classList.toggle("hidden", i === 0);
    next.textContent = i === pages.length - 1 ? T("Get started") : T("Next");
  };
  const prev = el("button", { class: "btn secondary", onclick: () => { i = Math.max(0, i - 1); show(); } }, T("Previous"));
  const next = el("button", { class: "btn primary", onclick: () => { if (i < pages.length - 1) { i++; show(); } else { done(); closeTopModal(); } } }, T("Next"));
  const skip = el("button", { class: "btn-link", onclick: () => { done(); closeTopModal(); } }, T("Skip"));
  show();
  await modal(T("Welcome guide"), [body, el("div", { class: "welcome-nav" }, skip, el("span", { class: "grow" }), prev, next)], [], { wide: true, onOpen: () => next.focus() });
  welcomeOpen = false;
  done();
}

async function securityModal() {
  const c = client.getCrypto();
  if (!c) return toast(T("Encryption is not available on this device."), true);
  let verified = false, backup = null, hasCS = false;
  try { verified = (await c.getDeviceVerificationStatus(me, client.getDeviceId()))?.crossSigningVerified; } catch {}
  try { backup = await c.getActiveSessionBackupVersion(); } catch {}
  try { hasCS = await c.userHasCrossSigningKeys(); } catch {}
  const status = el("div", { class: "status-line" });
  const key = el("input", { placeholder: T("Recovery key or security phrase"), type: "password" });
  const devices = el("div");
  (async () => {
    try {
      const map = await c.getUserDeviceInfo([me], true);
      const devs = [...(map.get(me)?.values() || [])];
      devices.replaceChildren(...await Promise.all(devs.map(async (d) => {
        const s = await c.getDeviceVerificationStatus(me, d.deviceId).catch(() => null);
        const ok = s?.crossSigningVerified;
        return el("div", { class: "device" }, el("span", { class: ok ? "ok" : "ko", html: icon(ok ? "shield-check" : "shield", 20) }),
          el("div", { class: "dn" }, el("div", {}, (d.displayName || d.deviceId) + (d.deviceId === client.getDeviceId() ? T(" (this device)") : "")), el("div", {}, `${d.deviceId} · ${ok ? T("verified") : T("not verified")}`)));
      })));
    } catch { devices.textContent = T("Device list unavailable."); }
  })();

  const restore = async () => {
    const k = key.value.trim();
    if (!k) { status.textContent = T("Enter your recovery key."); return KEEP; }
    status.textContent = T("Checking the key…");
    try {
      try { pendingRecoveryKey = decodeRecoveryKey(k); }
      catch {
        const keyId = await client.secretStorage.getDefaultKeyId();
        const info = (await client.secretStorage.getKey(keyId))?.[1];
        if (!info?.passphrase) throw new Error(T("Invalid recovery key"));
        pendingRecoveryKey = await deriveRecoveryKeyFromPassphrase(k, info.passphrase.salt, info.passphrase.iterations, info.passphrase.bits || 256);
      }
      status.textContent = T("Verifying the device…");
      await c.bootstrapCrossSigning({});
      try { await c.crossSignDevice(client.getDeviceId()); } catch {}
      status.textContent = T("Restoring encrypted history…");
      try {
        await c.loadSessionBackupPrivateKeyFromSecretStorage();
        await c.checkKeyBackupAndEnable();
        const res = await c.restoreKeyBackup();
        toast(T("Device verified. {0} key(s) restored out of {1}.", res?.imported ?? 0, res?.total ?? 0), "ok");
      } catch (e) { toast(T("Device verified. Key backup: ") + e.message, "ok"); }
      scheduleTimeline();
      return true;                                    // done: the dialog closes (errors keep it open, with the reason)
    } catch (e) { status.textContent = T("Error: ") + (e.message || e); }
    finally { pendingRecoveryKey = null; }
    return KEEP;
  };
  const setup = async () => {
    status.textContent = T("Creating keys…");
    try {
      let created = null;
      await c.bootstrapCrossSigning({
        authUploadDeviceSigningKeys: async (makeRequest) => {
          try { await makeRequest(null); }
          catch (e) {
            const flows = e.data?.flows || [];
            if (flows.some((f) => f.stages?.includes("m.login.password"))) {
              const pw = el("input", { type: "password" });
              const v = await modal(T("Confirm your password"), el("label", {}, T("Password"), pw), [[T("Cancel"), "secondary", null], [T("Confirm"), "primary", () => pw.value]]);
              if (!v) throw new Error(T("Cancelled"));
              await makeRequest({ type: "m.login.password", identifier: { type: "m.id.user", user: me }, password: v, session: e.data?.session });
            } else {
              const stage = flows[0]?.stages?.[0] || "m.login.sso";
              // Native OIDC server: the reset is confirmed on the provider's account page
              const url = e.data?.params?.[stage]?.url || (stage === "org.matrix.cross_signing_reset" ? await accountManagementUrl("org.matrix.cross_signing_reset") : client.getFallbackAuthUrl(stage, e.data?.session));
              window.desktop.openExternal(url);
              const done = await modal(T("Confirm your identity"), el("p", {}, T("A page has opened in your browser. Confirm your identity, then click Continue.")), [[T("Cancel"), "secondary", false], [T("Continue"), "primary", true]]);
              if (!done) throw new Error(T("Cancelled"));
              await makeRequest({ session: e.data?.session });
            }
          }
        },
      });
      await c.bootstrapSecretStorage({
        setupNewSecretStorage: true, setupNewKeyBackup: true,
        createSecretStorageKey: async () => { created = await c.createRecoveryKeyFromPassphrase(); pendingRecoveryKey = created.privateKey; return created; },
      });
      pendingRecoveryKey = null;
      await modal(T("Your recovery key"), [el("p", {}, T("Keep this key somewhere safe (password manager). It will let you read your encrypted messages on a new device.")),
        el("div", { class: "recovery-key" }, created.encodedPrivateKey)],
        [[T("Copy"), "secondary", () => { navigator.clipboard.writeText(created.encodedPrivateKey); toast(T("Key copied"), "ok"); return KEEP; }], [T("I have saved my key"), "primary", true]], { noClose: true });
      toast(T("Encryption set up."), "ok");
      return true;                                    // done: the dialog closes
    } catch (e) { status.textContent = T("Error: ") + e.message; pendingRecoveryKey = null; }
    return KEEP;
  };
  const withOther = async () => {
    try { const req = await c.requestOwnUserVerification(); closeTopModal(); runVerification(req); }
    catch (e) { status.textContent = T("Error: ") + e.message; }
    return KEEP;
  };
  // resolves true once the recovery key is validated or encryption set up (the welcome guide updates itself)
  return modal(T("Security and encryption"), [
    el("div", { class: "toggle-row", style: { marginTop: 0 } }, el("div", {}, T("This device"), el("small", {}, client.getDeviceId())), el("b", { style: { color: verified ? "var(--success)" : "var(--danger)" } }, verified ? T("Verified") : T("Not verified"))),
    el("div", { class: "toggle-row" }, el("div", {}, T("Key backup"), el("small", {}, T("Lets you recover the encrypted history."))), el("b", {}, backup ? T("Active") : T("Inactive"))),
    hasCS ? el("div", {}, el("label", {}, verified ? T("Restore history with the recovery key") : T("Verify with the recovery key"), key)) :
      el("p", {}, T("Encryption is not set up for your account yet. Set it up to get a recovery key.")),
    status,
    el("label", {}, T("Your devices")), devices,
  ], [
    hasCS ? [T("Verify from another device"), "secondary", withOther] : null,
    hasCS ? [T("Validate key"), "primary", restore] : [T("Set up encryption"), "primary", setup],
  ], { wide: true });
}

async function verifyUser(userId) {
  const c = client.getCrypto();
  if (!c) return;
  const map = directMap();
  let room = (map[userId] || []).map((id) => client.getRoom(id)).find((r) => r?.getMyMembership() === "join");
  if (!room) return toast(T("First open a direct message with this person to verify them."), true);
  try { runVerification(await c.requestVerificationDM(userId, room.roomId)); }
  catch (e) { toast(e.message, true); }
}

function onVerificationRequest(request, acc = activeAcc) {
  if (request.initiatedByMe) return;
  const who = (request.isSelfVerification ? T("Another of your devices") : (acc.client.getUser(request.otherUserId)?.displayName || request.otherUserId)) + (multi() ? ` (${accLabel(acc)})` : "");
  if (request.phase === VerificationPhase.Cancelled || request.phase === VerificationPhase.Done) return;
  const t = toast(T("{0} is requesting verification.", who), "", [T("Verify"), async () => { try { useAccount(acc); await request.accept(); runVerification(request); } catch (e) { toast(e.message, true); } }]);
  request.on(VerificationRequestEvent.Change, () => { if (request.phase === VerificationPhase.Cancelled) t.remove(); });
}

function runVerification(request) {
  const body = el("div");
  let started = false, finished = false;
  const set = (...nodes) => body.replaceChildren(...nodes);
  const who = request.isSelfVerification ? T("your other device") : (client.getUser(request.otherUserId)?.displayName || request.otherUserId);
  const onSas = (sas) => {
    const emojis = sas.sas.emoji || [];
    set(el("p", {}, T("Check that the emojis below appear in the same order on {0}.", who)),
      el("div", { class: "sas" }, emojis.map(([e, n]) => el("div", {}, e, el("small", {}, tOr("sas:" + e.replace(/\ufe0f/g, ""), n))))),
      el("div", { style: { display: "flex", gap: "8px", justifyContent: "flex-end" } },
        el("button", { class: "btn secondary-danger", onclick: () => { sas.mismatch(); } }, T("They don't match")),
        el("button", { class: "btn primary", onclick: (e) => { e.currentTarget.disabled = true; sas.confirm(); set(el("p", {}, T("Waiting for confirmation from {0}…", who))); } }, T("They match"))));
  };
  const startVerifier = (verifier) => {
    verifier.on(VerifierEvent.ShowSas, onSas);
    const cb = verifier.getShowSasCallbacks?.();
    if (cb) onSas(cb);
    verifier.verify().catch((e) => { if (!finished) set(el("p", { class: "error" }, T("Verification interrupted: ") + (e.message || e))); });
  };
  const update = async () => {
    switch (request.phase) {
      case VerificationPhase.Requested:
      case VerificationPhase.Unsent:
        set(el("p", {}, request.initiatedByMe ? T("Accept the verification request on {0}.", who) : T("Preparing…")));
        break;
      case VerificationPhase.Ready:
        set(el("p", {}, T("Starting verification…")));
        if (request.initiatedByMe && !started) { started = true; try { startVerifier(await request.startVerification("m.sas.v1")); } catch (e) { set(el("p", { class: "error" }, e.message)); } }
        break;
      case VerificationPhase.Started:
        if (!started && request.verifier) { started = true; startVerifier(request.verifier); }
        break;
      case VerificationPhase.Done:
        finished = true;
        set(el("p", {}, T("✔ Verification successful with {0}.", who)));
        scheduleTimeline();
        break;
      case VerificationPhase.Cancelled:
        if (!finished) set(el("p", { class: "error" }, T("The verification was cancelled.")));
        break;
    }
  };
  request.on(VerificationRequestEvent.Change, update);
  update();
  modal(T("Verification"), body, [[T("Close"), "secondary", null]]).then(() => {
    if (!finished && request.phase !== VerificationPhase.Cancelled) request.cancel().catch(() => {});
  });
}

// ======================================================================
//  Start-up
// ======================================================================
if (Notification.permission === "default") Notification.requestPermission().catch(() => {});
(async () => {
  setMediaClients(() => accounts.map((a) => a.client).filter(Boolean));
  records = loadRecords();
  await loadDrafts();
  if (records.length) {
    listGate.booting = true;
    listGate.deadline = Date.now() + 15000;       // an unreachable server does not block the display
    setTimeout(scheduleRoomList, 15100);
    if (await showRoomIndex()) showApp();
  }
  for (const rec of [...records]) {
    const acc = makeAcc(rec);
    try { if (!(await loadSession(acc))) throw new Error(T("no session")); }
    catch (e) {
      console.error(e);
      toast(T("An account could not be reopened ({0}): sign in again.", e.message), true);
      records = records.filter((r) => r !== rec);
      saveRecords();
      continue;
    }
    try { await startAccount(acc, { activate: !activeAcc }); }
    catch (e) { console.error(e); toast(T("Error while starting {0}: {1}", acc.session?.userId || T("an account"), e.message), true); }
  }
  listGate.booting = false;
  scheduleRoomList();
  if (!accounts.length) return showLogin();
  goHome(false);
})();
