// Administration panel (server administrators): server state, users, rooms.
// Calls the Synapse admin API through AdminApi; every destructive action is confirmed.
import { el, modal, confirmModal, toast, KEEP, fmtTime, fmtDay } from "./util.js";
import { t as T, tp } from "./i18n.js";
import { generatePassword, userBadges, parseMxc, humanSize, parseCsv, csvBool } from "./admin.js";

const PAGE = 50;
// Matrix Authentication Service admin API (MasAdminApi) when the server uses it: accounts are managed there
let mas = null;
// replaceChildren() shows null / undefined as the text "null": absent sections are skipped
const put = (node, ...kids) => node.replaceChildren(...kids.filter((k) => k !== null && k !== undefined && k !== false));
const localpart = (userId) => String(userId).replace(/^@/, "").split(":")[0];
const domainOf = (userId) => String(userId).split(":").slice(1).join(":");
const fmtDate = (ts) => (ts ? `${fmtDay(ts)} ${fmtTime(ts)}` : "—");
const errText = (e) => e?.message || String(e);

/**
 * Opens the panel.
 * @param opts.api AdminApi
 * @param opts.me administrator's user ID (their own account cannot be deactivated from here)
 * @param opts.onLeave optional: "leave admin mode" (OIDC: the admin token is revoked)
 */
export function openAdminPanel({ api, mas: masApi = null, me, onLeave }) {
  mas = masApi;
  const tabs = el("div", { class: "adm-tabs", role: "tablist" });
  const view = el("div", { class: "adm-view" });
  const show = (name) => {
    for (const b of tabs.children) b.setAttribute("aria-selected", String(b.dataset.tab === name));
    // a fresh pane per tab: a tab still loading when another one is chosen writes into a pane no longer shown
    const pane = el("div", { class: "adm-pane" }, el("div", { class: "tl-info" }, T("Loading…")));
    put(view, pane);
    ({ server: serverTab, users: usersTab, rooms: roomsTab, reports: reportsTab, stats: statsTab, federation: federationTab, tokens: tokensTab })[name](pane, api, me)
      .catch((e) => put(pane, el("div", { class: "error" }, errText(e))));
  };
  for (const [k, l] of [["server", T("Server")], ["users", T("Users")], ["rooms", T("Rooms")], ["reports", T("Reports")], ["stats", T("Statistics")],
    ["federation", T("Federation")], ["tokens", T("Registration tokens")]]) {
    tabs.append(el("button", { class: "adm-tab", role: "tab", "data-tab": k, onclick: () => show(k) }, l));
  }
  show("server");
  return modal(T("Administration"), el("div", { class: "adm" }, tabs, view),
    [onLeave ? [T("Leave admin mode"), "secondary-danger", async () => { await onLeave(); return null; }] : null, [T("Close"), "secondary", null]],
    { wide: true });
}

// ---------- server ----------
async function serverTab(view, api) {
  const [version, users, rooms, bg, tasks, masVersion] = await Promise.all([
    api.serverVersion().catch(() => null),
    api.listUsers({ limit: 1 }).catch(() => null),
    api.listRooms({ limit: 1 }).catch(() => null),
    api.backgroundUpdates().catch(() => null),
    api.scheduledTasks().catch(() => null),
    mas ? mas.version().catch(() => null) : null,
  ]);
  const active = (tasks?.scheduled_tasks || []).filter((t) => t.status === "active" || t.status === "scheduled");
  const field = (label, value) => el("div", { class: "info-field" }, el("b", {}, label), el("div", { class: "adm-value" }, value ?? "—"));
  put(view, 
    field(T("Synapse version"), version?.server_version),
    mas ? field(T("Matrix Authentication Service version"), masVersion?.version) : null,
    field(T("Accounts"), users ? String(users.total ?? "—") : null),
    field(T("Rooms"), rooms ? String(rooms.total_rooms ?? "—") : null),
    field(T("Database updates in progress"), bg ? (bg.enabled === false ? T("Paused") : Object.keys(bg.current_updates || {}).length ? Object.values(bg.current_updates).map((u) => u.name).join(", ") : T("None")) : null),
    field(T("Background tasks in progress"), tasks ? (active.length ? active.map((t) => `${t.action} (${t.status})`).join(", ") : T("None")) : null));
}

// ---------- lists (search + "load more") ----------
function pagedList(view, { placeholder, load, row, toolbar = [] }) {
  const search = el("input", { type: "search", placeholder, "aria-label": placeholder });
  const list = el("div", { class: "adm-list", role: "list" });
  const more = el("button", { class: "btn secondary small hidden" }, T("Load more"));
  const count = el("small", { class: "adm-count" });
  let from = 0, seq = 0;
  const fetchPage = async (reset) => {
    const mine = ++seq;
    if (reset) { from = 0; put(list, el("div", { class: "tl-info" }, T("Loading…"))); }
    try {
      const { items, next, total } = await load(from, search.value.trim());
      if (mine !== seq) return;
      if (reset) put(list);
      list.append(...items.map(row));
      if (!list.children.length) list.append(el("div", { class: "tl-info" }, T("No result")));
      from = next ?? null;
      more.classList.toggle("hidden", from === null || from === undefined);
      count.textContent = total !== undefined ? tp(total, "{0} result", "{0} results") : "";
    } catch (e) { if (mine === seq) put(list, el("div", { class: "error" }, errText(e))); }
  };
  let timer;
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => fetchPage(true), 300); });
  more.addEventListener("click", () => fetchPage(false));
  put(view, el("div", { class: "adm-bar" }, search, ...toolbar), count, list, more);
  fetchPage(true);
  return { reload: () => fetchPage(true) };
}

const badge = (kind) => el("span", { class: "adm-badge " + kind }, ({
  admin: T("admin"), deactivated: T("deactivated"), suspended: T("suspended"), "shadow-banned": T("shadow-banned"), guest: T("guest"), bot: T("bot"),
  encrypted: T("encrypted"), public: T("public"), blocked: T("blocked"), locked: T("locked"), revoked: T("revoked"), quarantined: T("quarantined"), protected: T("protected"),
  reachable: T("reachable"), unreachable: T("unreachable"), expired: T("expired"),
})[kind] || kind);

// ---------- users ----------
async function usersTab(view, api, me) {
  const list = pagedList(view, {
    placeholder: T("Search a user (name or ID)"),
    load: async (from, q) => {
      const r = await api.listUsers({ from, limit: PAGE, name: q || undefined });
      return { items: r.users || [], next: r.next_token, total: r.total };
    },
    row: (u) => el("button", { class: "adm-row", role: "listitem", onclick: () => userDetail(view, api, me, u.name, () => usersTab(view, api, me)) },
      el("span", { class: "adm-main" }, el("b", {}, u.displayname || u.name), el("small", {}, u.name)),
      el("span", { class: "adm-badges" }, ...userBadges(u).map(badge)),
      el("small", { class: "adm-meta" }, u.creation_ts ? fmtDay(u.creation_ts) : "")),
    toolbar: [el("button", { class: "btn small secondary", onclick: () => importCsv(api, me, () => list.reload()) }, T("Import (CSV)")),
      el("button", { class: "btn small primary", onclick: () => createUser(api, () => list.reload()) }, T("Create a user"))],
  });
}

/** Creates an account: through MAS when the server uses it (password, admin and e-mail set there), otherwise Synapse. */
async function createAccount(api, userId, { password, displayname, admin = false, email } = {}) {
  if (mas) {
    const u = await mas.createUser(localpart(userId), displayname || undefined);
    if (password) await mas.setPassword(u.id, password);
    if (admin) await mas.setAdmin(u.id, true);
    if (email) await mas.addEmail(u.id, email);
    return;
  }
  await api.putUser(userId, { password, displayname: displayname || undefined, admin, ...(email ? { threepids: [{ medium: "email", address: email }] } : {}) });
}

const VALID_ID = /^@[^:\s]+:\S+$/;

/** CSV import: one account per line (username or id, displayname, password, admin, email); preview, then results per line. */
async function importCsv(api, me, done) {
  const file = el("input", { type: "file", accept: ".csv,text/csv", "aria-label": T("CSV file") });
  const preview = el("div", { class: "adm-csv" });
  const server = domainOf(me);
  let rows = [];
  const toId = (r) => {
    const v = (r.id || r.user_id || r.username || r.localpart || "").trim();
    return !v ? "" : v.startsWith("@") ? v : `@${v}:${server}`;
  };
  file.addEventListener("change", async () => {
    rows = parseCsv(await file.files[0].text()).map((r) => ({ id: toId(r), displayname: r.displayname || r.name || "", password: r.password || "", admin: csvBool(r.admin || r.is_admin), email: r.email || "" }));
    const bad = rows.filter((r) => !VALID_ID.test(r.id));
    put(preview, 
      el("p", {}, tp(rows.length - bad.length, "{0} account to create", "{0} accounts to create"),
        bad.length ? el("span", { class: "error" }, " · " + tp(bad.length, "{0} line without a valid user ID (ignored)", "{0} lines without a valid user ID (ignored)")) : null),
      el("div", { class: "adm-list" }, ...rows.slice(0, 8).map((r) => el("div", { class: "adm-row static" },
        el("span", { class: "adm-main" }, el("b", {}, r.displayname || r.id), el("small", {}, [r.id, r.email, r.admin ? T("admin") : ""].filter(Boolean).join(" · ")))))),
      rows.length > 8 ? el("small", {}, T("… and {0} more", rows.length - 8)) : null);
  });
  const ok = await modal(T("Import accounts (CSV)"), [
    el("p", { class: "hint" }, T("First line: column names. Columns: username (or id), displayname, password (generated when empty), admin (yes / no), email.")),
    file, preview,
  ], [[T("Cancel"), "secondary", null], [T("Import"), "primary", () => (rows.some((r) => VALID_ID.test(r.id)) ? true : (toast(T("Choose a CSV file with at least one account."), true), KEEP))]], { wide: true });
  if (!ok) return;
  const results = [], generated = [];
  for (const r of rows.filter((x) => VALID_ID.test(x.id))) {
    const password = r.password || generatePassword();
    try {
      await createAccount(api, r.id, { password, displayname: r.displayname, admin: r.admin, email: r.email });
      results.push([r.id, true]);
      if (!r.password) generated.push(`${r.id};${password}`);
    } catch (e) { results.push([r.id, false, errText(e)]); }
  }
  const okCount = results.filter((x) => x[1]).length;
  await modal(T("Import finished"), [
    el("p", {}, T("{0} created, {1} failed.", okCount, results.length - okCount)),
    el("div", { class: "adm-list" }, ...results.map(([id, good, err]) => el("div", { class: "adm-row static" }, el("span", { class: "adm-main" }, el("b", {}, id), el("small", { class: good ? "" : "error" }, good ? T("created") : err))))),
    generated.length ? el("div", {}, el("p", { class: "hint" }, T("Generated passwords (copy them now: they are not kept):")), el("pre", { class: "adm-quote adm-passwords" }, "user_id;password\n" + generated.join("\n"))) : null,
  ], [[T("Close"), "primary", null]], { wide: true });
  done();
}


async function createUser(api, done) {
  const id = el("input", { placeholder: "@name:server", "aria-label": T("User ID") });
  const name = el("input", { "aria-label": T("Display name") });
  const pw = el("input", { value: generatePassword(), "aria-label": T("Password") });
  const admin = el("input", { type: "checkbox" });
  const ok = await modal(T("Create a user"), [
    el("label", {}, T("User ID"), id, el("div", { class: "hint" }, T("Full ID, e.g. @jane:example.com"))),
    el("label", {}, T("Display name"), name),
    el("label", {}, T("Password"), pw, el("div", { class: "hint" }, T("Generated; give it to the person, who can change it."))),
    el("label", { class: "check" }, admin, el("span", {}, T("Server administrator"))),
  ], [[T("Cancel"), "secondary", null], [T("Create"), "primary", () => (/^@[^:\s]+:\S+$/.test(id.value.trim()) ? true : (toast(T("Enter a full user ID, e.g. @jane:example.com"), true), KEEP))]]);
  if (!ok) return;
  try {
    await createAccount(api, id.value.trim(), { password: pw.value, displayname: name.value.trim(), admin: admin.checked });
    toast(T("User created: {0}", id.value.trim()), "ok");
    done();
  } catch (e) { toast(errText(e), true); }
}

async function userDetail(view, api, me, userId, back) {
  put(view, el("div", { class: "tl-info" }, T("Loading…")));
  const [u, devs, rooms, masUser] = await Promise.all([api.getUser(userId), api.devices(userId).catch(() => ({ devices: [] })), api.joinedRooms(userId).catch(() => ({ joined_rooms: [] })),
    mas && domainOf(userId) === domainOf(me) ? mas.userByUsername(localpart(userId)).catch(() => null) : null]);
  const self = userId === me;
  // with MAS, the account's state comes from MAS (admin = "can request admin", locked, deactivated)
  const isAdmin = masUser ? masUser.admin : u.admin, isDeactivated = masUser ? !!masUser.deactivated_at : u.deactivated;
  const reload = () => userDetail(view, api, me, userId, back).catch((e) => toast(errText(e), true));
  const act = (label, cls, fn, disabled = false) => el("button", { class: "btn small " + cls, disabled, onclick: async () => { try { if ((await fn()) !== false) reload(); } catch (e) { toast(errText(e), true); } } }, label);

  const actions = el("div", { class: "cb-actions" },
    act(T("Reset the password"), "secondary", () => resetPassword(api, userId, masUser), isDeactivated),
    act(isAdmin ? T("Remove admin rights") : T("Make server admin"), "secondary", async () => {
      if (!(await confirmModal(isAdmin ? T("Remove admin rights") : T("Make server admin"), T("Change the server administration rights of {0}?", userId), T("Confirm")))) return false;
      if (masUser) await mas.setAdmin(masUser.id, !isAdmin); else await api.setAdmin(userId, !isAdmin);
    }, self),
    masUser ? act(masUser.locked_at ? T("Unlock") : T("Lock"), "secondary", async () => {
      if (!masUser.locked_at && !(await confirmModal(T("Lock"), T("{0} is signed out and can no longer sign in, until unlocked. Their data is kept.", userId), T("Lock"), true))) return false;
      if (masUser.locked_at) await mas.unlock(masUser.id); else await mas.lock(masUser.id);
    }, self) : null,
    act(u.suspended ? T("Unsuspend") : T("Suspend"), "secondary", async () => {
      if (!u.suspended && !(await confirmModal(T("Suspend"), T("{0} will no longer be able to send messages or join rooms until unsuspended.", userId), T("Suspend"), true))) return false;
      await api.suspend(userId, !u.suspended);
    }, self || u.deactivated),
    act(u.shadow_banned ? T("Remove the shadow-ban") : T("Shadow-ban"), "secondary", async () => {
      if (!u.shadow_banned && !(await confirmModal(T("Shadow-ban"), T("The messages of {0} will seem sent to them but reach nobody.", userId), T("Shadow-ban"), true))) return false;
      await api.shadowBan(userId, !u.shadow_banned);
    }, self || u.deactivated),
    act(T("Delete all their messages"), "secondary-danger", async () => {
      if (!(await confirmModal(T("Delete all their messages"), T("Every message of {0} is deleted for everyone, in every room of this server. This cannot be undone.", userId), T("Delete"), true))) return false;
      await api.redactUserEvents(userId);
      toast(T("Deletion started."), "ok");
    }, self),
    isDeactivated
      ? act(T("Reactivate"), "primary", () => reactivate(api, userId, masUser))
      : act(T("Deactivate"), "secondary-danger", () => deactivate(api, userId, masUser), self));

  const devices = el("div", { class: "adm-list" }, ...(devs.devices || []).map((d) => el("div", { class: "adm-row static" },
    el("span", { class: "adm-main" }, el("b", {}, d.display_name || d.device_id), el("small", {}, d.device_id + (d.last_seen_ip ? " · " + d.last_seen_ip : ""))),
    el("small", { class: "adm-meta" }, d.last_seen_ts ? T("Last seen {0}", fmtDate(d.last_seen_ts)) : ""),
    el("button", { class: "btn small secondary", onclick: async () => {
      const name = el("input", { value: d.display_name || "", "aria-label": T("Device name") });
      if (!(await modal(T("Rename the device"), el("label", {}, T("Device name"), name), [[T("Cancel"), "secondary", null], [T("Save"), "primary", true]]))) return;
      try { await api.renameDevice(userId, d.device_id, name.value.trim()); reload(); } catch (e) { toast(errText(e), true); }
    } }, T("Rename")),
    el("button", { class: "btn small secondary-danger", onclick: async () => {
      if (!(await confirmModal(T("Sign out the device"), T("The device {0} will be signed out; its unsaved encryption keys are lost.", d.device_id), T("Sign out"), true))) return;
      try { await api.deleteDevice(userId, d.device_id); reload(); } catch (e) { toast(errText(e), true); }
    } }, T("Sign out")))));
  if (!devices.children.length) devices.append(el("div", { class: "tl-info" }, T("No device")));

  const roomList = el("div", { class: "adm-list" });
  for (const roomId of (rooms.joined_rooms || []).slice(0, 100)) {
    const r = el("button", { class: "adm-row", onclick: () => roomDetail(view, api, roomId, reload) }, el("span", { class: "adm-main" }, el("b", {}, roomId), el("small", {}, "")));
    roomList.append(r);
    api.getRoom(roomId).then((d) => { r.querySelector("b").textContent = d.name || d.canonical_alias || roomId; r.querySelector("small").textContent = d.name ? roomId : ""; }).catch(() => {});
  }
  if (!roomList.children.length) roomList.append(el("div", { class: "tl-info" }, T("No room")));

  put(view, 
    el("button", { class: "btn small secondary adm-back", onclick: back }, "← " + T("Users")),
    el("div", { class: "adm-head" }, el("h3", {}, u.displayname || userId), el("small", {}, userId),
      el("span", { class: "adm-badges" }, ...userBadges({ ...u, admin: isAdmin, deactivated: isDeactivated }).map(badge), masUser?.locked_at ? badge("locked") : null)),
    el("div", { class: "adm-fields" },
      el("div", {}, el("b", {}, T("Created")), " ", fmtDate(u.creation_ts)),
      masUser ? null : el("div", {}, el("b", {}, T("E-mail addresses")), " ", (u.threepids || []).map((t) => t.address).join(", ") || "—"),
      masUser ? null : el("div", {}, el("b", {}, T("Identity provider links")), " ", (u.external_ids || []).map((x) => `${x.auth_provider}: ${x.external_id}`).join(", ") || "—")),
    actions,
    masUser ? masSections(masUser, reload) : null,
    el("h4", {}, T("Advanced settings")),
    advancedSection(api, userId),
    el("h4", {}, T("Devices"), " ", el("small", {}, String((devs.devices || []).length))),
    devices,
    el("h4", {}, T("Rooms"), " ", el("small", {}, String((rooms.joined_rooms || []).length))),
    roomList,
    el("h4", {}, T("Media")),
    userMediaSection(api, userId));
}

/** Media uploaded by a user: preview, quarantine, protection, deletion (one by one or all). */
function userMediaSection(api, userId) {
  const box = el("div", {});
  const load = async () => {
    put(box, el("div", { class: "tl-info" }, T("Loading…")));
    const r = await api.userMedia(userId, { limit: 100 });
    const media = r.media || [];
    const server = userId.split(":").slice(1).join(":");
    const act = (label, cls, fn) => el("button", { class: "btn small " + cls, onclick: async () => { try { if ((await fn()) !== false) load(); } catch (e) { toast(errText(e), true); } } }, label);
    const rows = media.map((m) => {
      const prev = el("span", { class: "adm-thumb" });
      const row = el("div", { class: "adm-row static" }, prev,
        el("span", { class: "adm-main" }, el("b", {}, m.upload_name || m.media_id), el("small", {}, `${m.media_type || "?"} · ${humanSize(m.media_length, [T("B"), T("KB"), T("MB"), T("GB"), "TB"])} · ${fmtDate(m.created_ts)}`)),
        el("span", { class: "adm-badges" }, m.quarantined_by ? badge("quarantined") : null, m.safe_from_quarantine ? badge("protected") : null),
        /^image\//.test(m.media_type || "") && !m.quarantined_by ? el("button", { class: "btn small secondary", onclick: async (e) => {
          e.currentTarget.remove();
          const b = await api.mediaThumbnail(server, m.media_id).catch(() => null);
          if (b) prev.append(el("img", { src: URL.createObjectURL(b), alt: m.upload_name || "" }));
        } }, T("Preview")) : null,
        act(m.quarantined_by ? T("Release") : T("Quarantine"), "secondary", () => api.quarantineMedia(server, m.media_id, !m.quarantined_by)),
        act(m.safe_from_quarantine ? T("Unprotect") : T("Protect"), "secondary", () => api.protectMedia(m.media_id, !m.safe_from_quarantine)),
        act(T("Delete"), "secondary-danger", async () => {
          if (!(await confirmModal(T("Delete the media"), T("The file is deleted from the server; messages that show it will show an error. This cannot be undone."), T("Delete"), true))) return false;
          await api.deleteMedia(server, m.media_id);
        }));
      return row;
    });
    put(box, 
      el("small", { class: "adm-count" }, tp(r.total ?? media.length, "{0} file", "{0} files")),
      el("div", { class: "cb-actions" },
        act(T("Quarantine all their media"), "secondary", async () => {
          if (!(await confirmModal(T("Quarantine all their media"), T("Their files can no longer be downloaded by anyone (protected files excepted)."), T("Quarantine"), true))) return false;
          await api.quarantineUserMedia(userId);
        }),
        act(T("Delete all their media"), "secondary-danger", async () => {
          if (!(await confirmModal(T("Delete all their media"), T("Every file uploaded by {0} is deleted from the server. This cannot be undone.", userId), T("Delete"), true))) return false;
          await api.deleteUserMedia(userId);
        })),
      el("div", { class: "adm-list" }, ...rows, rows.length ? null : el("div", { class: "tl-info" }, T("No media"))));
  };
  load().catch((e) => put(box, el("div", { class: "error" }, errText(e))));
  return box;
}

async function resetPassword(api, userId, masUser) {
  const pw = el("input", { value: generatePassword(), "aria-label": T("New password") });
  const logout = el("input", { type: "checkbox", checked: true });
  const ok = await modal(T("Reset the password"), [
    el("label", {}, T("New password"), pw, el("div", { class: "hint" }, T("Generated; you can type another one."))),
    masUser ? null : el("label", { class: "check" }, logout, el("span", {}, T("Sign out all their devices"))),
  ], [[T("Cancel"), "secondary", null], [T("Reset"), "primary", () => (pw.value.length >= 8 ? true : (toast(T("At least 8 characters."), true), KEEP))]]);
  if (!ok) return false;
  if (masUser) await mas.setPassword(masUser.id, pw.value);
  else await api.resetPassword(userId, pw.value, logout.checked);
  toast(T("Password reset for {0}.", userId), "ok");
}

async function deactivate(api, userId, masUser) {
  const erase = el("input", { type: "checkbox" });
  const ok = await modal(T("Deactivate the account"), [
    el("p", {}, T("{0} will be signed out everywhere, removed from all rooms and unable to sign in again.", userId)),
    el("label", { class: "check" }, erase, el("span", {}, T("Also erase their messages"), el("div", { class: "hint" }, T("Messages are hidden from people who join later (right to erasure)."))))],
  [[T("Cancel"), "secondary", null], [T("Deactivate"), "danger", true]]);
  if (!ok) return false;
  if (masUser) await mas.deactivate(masUser.id, erase.checked); else await api.deactivate(userId, erase.checked);
  toast(T("Account deactivated: {0}", userId), "ok");
}

async function reactivate(api, userId, masUser) {
  if (masUser) {
    if (!(await confirmModal(T("Reactivate the account"), T("{0} will be able to sign in again.", userId), T("Reactivate")))) return false;
    await mas.reactivate(masUser.id);
    return toast(T("Account reactivated: {0}", userId), "ok");
  }
  const pw = el("input", { value: generatePassword(), "aria-label": T("New password") });
  const ok = await modal(T("Reactivate the account"), [
    el("label", {}, T("New password"), pw, el("div", { class: "hint" }, T("Required by the server, unless sign-in is delegated to an identity provider.")))],
  [[T("Cancel"), "secondary", null], [T("Reactivate"), "primary", true]]);
  if (!ok) return false;
  await api.reactivate(userId, pw.value);
  toast(T("Account reactivated: {0}", userId), "ok");
}

// ---------- rooms ----------
async function roomsTab(view, api) {
  pagedList(view, {
    placeholder: T("Search a room (name, alias or ID)"),
    load: async (from, q) => {
      const r = await api.listRooms({ from, limit: PAGE, search: q || undefined });
      return { items: r.rooms || [], next: r.next_batch, total: r.total_rooms };
    },
    row: (r) => el("button", { class: "adm-row", role: "listitem", onclick: () => roomDetail(view, api, r.room_id, () => roomsTab(view, api)) },
      el("span", { class: "adm-main" }, el("b", {}, r.name || r.canonical_alias || r.room_id), el("small", {}, r.canonical_alias || r.room_id)),
      el("span", { class: "adm-badges" }, r.encryption ? badge("encrypted") : null, r.public ? badge("public") : null),
      el("small", { class: "adm-meta" }, tp(r.joined_members || 0, "{0} member", "{0} members"))),
  });
}

async function roomDetail(view, api, roomId, back) {
  put(view, el("div", { class: "tl-info" }, T("Loading…")));
  const [r, members, block] = await Promise.all([api.getRoom(roomId), api.roomMembers(roomId).catch(() => ({ members: [] })), api.blockStatus(roomId).catch(() => ({ block: false }))]);
  const reload = () => roomDetail(view, api, roomId, back).catch((e) => toast(errText(e), true));
  const act = (label, cls, fn) => el("button", { class: "btn small " + cls, onclick: async () => { try { if ((await fn()) !== false) reload(); } catch (e) { toast(errText(e), true); } } }, label);
  const askUser = async (title, label) => {
    const id = el("input", { placeholder: "@name:server", "aria-label": T("User ID") });
    const ok = await modal(title, el("label", {}, T("User ID"), id), [[T("Cancel"), "secondary", null], [label, "primary", true]]);
    return ok && id.value.trim();
  };
  put(view, 
    el("button", { class: "btn small secondary adm-back", onclick: back }, "← " + T("Back")),
    el("div", { class: "adm-head" }, el("h3", {}, r.name || r.canonical_alias || roomId), el("small", {}, roomId),
      el("span", { class: "adm-badges" }, r.encryption ? badge("encrypted") : null, r.public ? badge("public") : null, block.block ? badge("blocked") : null)),
    el("div", { class: "adm-fields" },
      el("div", {}, el("b", {}, T("Topic")), " ", r.topic || "—"),
      el("div", {}, el("b", {}, T("Creator")), " ", r.creator || "—"),
      el("div", {}, el("b", {}, T("Members")), " ", String(r.joined_members ?? "—"), " · ", el("b", {}, T("Local members")), " ", String(r.joined_local_members ?? "—")),
      el("div", {}, el("b", {}, T("Version")), " ", r.version || "—", " · ", el("b", {}, T("Join rule")), " ", r.join_rules || "—", " · ", el("b", {}, T("History")), " ", r.history_visibility || "—")),
    el("div", { class: "cb-actions" },
      el("button", { class: "btn small secondary", onclick: () => roomHistory(api, roomId, r.name || r.canonical_alias || roomId) }, T("History")),
      act(T("Add a user"), "secondary", async () => { const u = await askUser(T("Add a user to the room"), T("Add")); if (!u) return false; await api.joinUser(roomId, u); toast(T("{0} joined the room.", u), "ok"); }),
      act(T("Make a user room admin"), "secondary", async () => { const u = await askUser(T("Make a user room admin"), T("Confirm")); if (!u) return false; await api.makeRoomAdmin(roomId, u); toast(T("{0} is now administrator of the room.", u), "ok"); }),
      act(block.block ? T("Unblock") : T("Block"), "secondary", async () => {
        if (!block.block && !(await confirmModal(T("Block the room"), T("Nobody on this server will be able to join it any more."), T("Block"), true))) return false;
        await api.setBlocked(roomId, !block.block);
      }),
      act(T("Purge the history"), "secondary-danger", () => purgeHistory(api, roomId)),
      act(T("Delete the room"), "danger", async () => { if ((await deleteRoom(api, roomId)) === false) return false; back(); return false; })),
    r.room_type === "m.space" ? el("h4", {}, T("Space content")) : null,
    r.room_type === "m.space" ? (() => { const b = el("div", {}, el("small", {}, T("Loading…"))); spaceTree(api, roomId).then((t) => put(b, t)).catch((e) => put(b, el("div", { class: "error" }, errText(e)))); return b; })() : null,
    el("h4", {}, T("Media")),
    roomMediaSection(api, roomId),
    el("h4", {}, T("Members"), " ", el("small", {}, String((members.members || []).length))),
    el("div", { class: "adm-list" }, ...(members.members || []).slice(0, 500).map((m) => el("div", { class: "adm-row static" }, el("span", { class: "adm-main" }, el("small", {}, m))))));
}

function roomMediaSection(api, roomId) {
  const box = el("div", { class: "adm-bar" }, el("small", {}, T("Loading…")));
  api.roomMedia(roomId).then((r) => {
    put(box, el("small", { class: "adm-count" }, T("{0} files from this server, {1} from other servers", (r.local || []).length, (r.remote || []).length)),
      el("button", { class: "btn small secondary", disabled: !(r.local || []).length && !(r.remote || []).length, onclick: async () => {
        if (!(await confirmModal(T("Quarantine the room's media"), T("The files shared in this room can no longer be downloaded by anyone (protected files excepted)."), T("Quarantine"), true))) return;
        try { const q = await api.quarantineRoomMedia(roomId); toast(T("{0} files quarantined.", q.num_quarantined ?? ""), "ok"); } catch (e) { toast(errText(e), true); }
      } }, T("Quarantine the room's media")));
  }).catch((e) => put(box, el("small", { class: "error" }, errText(e))));
  return box;
}

// ---------- reports ----------
async function reportsTab(view, api, me) {
  pagedList(view, {
    placeholder: T("Filter by the person who reported (ID)"),
    load: async (from, q) => {
      const r = await api.listReports({ from, limit: PAGE, userId: q || undefined });
      return { items: r.event_reports || [], next: r.next_token, total: r.total };
    },
    row: (r) => el("button", { class: "adm-row", role: "listitem", onclick: () => reportDetail(view, api, me, r.id, () => reportsTab(view, api, me)) },
      el("span", { class: "adm-main" }, el("b", {}, r.reason || T("No reason given")), el("small", {}, T("{0} reported a message of {1} in {2}", r.user_id, r.sender, r.name || r.canonical_alias || r.room_id))),
      el("small", { class: "adm-meta" }, fmtDate(r.received_ts))),
  });
}

async function reportDetail(view, api, me, id, back) {
  put(view, el("div", { class: "tl-info" }, T("Loading…")));
  const r = await api.getReport(id);
  const ev = r.event_json || {};
  const body = ev.type === "m.room.encrypted" ? T("(encrypted message: content not readable by the server)") : ev.content?.body ?? JSON.stringify(ev.content || {});
  const act = (label, cls, fn) => el("button", { class: "btn small " + cls, onclick: async () => { try { await fn(); } catch (e) { toast(errText(e), true); } } }, label);
  put(view, 
    el("button", { class: "btn small secondary adm-back", onclick: back }, "← " + T("Reports")),
    el("div", { class: "adm-head" }, el("h3", {}, r.reason || T("No reason given")), el("small", {}, fmtDate(r.received_ts))),
    el("div", { class: "adm-fields" },
      el("div", {}, el("b", {}, T("Reported by")), " ", r.user_id),
      el("div", {}, el("b", {}, T("Author of the message")), " ", r.sender),
      el("div", {}, el("b", {}, T("Room")), " ", r.name || r.canonical_alias || r.room_id),
      r.score !== undefined && r.score !== null ? el("div", {}, el("b", {}, T("Severity")), " ", String(r.score)) : null),
    el("h4", {}, T("Reported message")),
    el("pre", { class: "adm-quote" }, String(body).slice(0, 5000)),
    el("div", { class: "cb-actions" },
      act(T("Author's account"), "secondary", () => userDetail(view, api, me, r.sender, () => reportDetail(view, api, me, id, back))),
      act(T("Room"), "secondary", () => roomDetail(view, api, r.room_id, () => reportDetail(view, api, me, id, back))),
      act(T("Delete the author's messages in this room"), "secondary-danger", async () => {
        if (!(await confirmModal(T("Delete the author's messages in this room"), T("Every message of {0} in this room is deleted for everyone. This cannot be undone.", r.sender), T("Delete"), true))) return;
        await api.redactUserEvents(r.sender, [r.room_id], r.reason || undefined);
        toast(T("Deletion started."), "ok");
      }),
      act(T("Close the report"), "primary", async () => { await api.deleteReport(id); toast(T("Report closed."), "ok"); back(); })));
}

// ---------- statistics ----------
async function statsTab(view, api) {
  const units = [T("B"), T("KB"), T("MB"), T("GB"), "TB"];
  const usersBox = el("div", {}), roomsBox = el("div", { class: "adm-list" });
  const days = el("input", { type: "number", min: "1", value: "90", "aria-label": T("Days"), style: { width: "80px" } });
  put(view, 
    el("h4", {}, T("Media space per user")), usersBox,
    el("h4", {}, T("Largest rooms in the database")), roomsBox,
    el("h4", {}, T("Copies of other servers' media")),
    el("div", { class: "adm-bar" }, el("span", {}, T("Remove the copies not used for")), days, el("span", {}, T("days")),
      el("button", { class: "btn small secondary-danger", onclick: async () => {
        const n = Math.max(1, +days.value || 90);
        if (!(await confirmModal(T("Remove the copies of other servers' media"), T("Copies not used for {0} days are removed; they are downloaded again when needed.", n), T("Remove"), true))) return;
        try { const r = await api.purgeRemoteMediaCache(Date.now() - n * 864e5); toast(tp(r.deleted || 0, "{0} file removed", "{0} files removed"), "ok"); } catch (e) { toast(errText(e), true); }
      } }, T("Remove"))));
  pagedList(usersBox, {
    placeholder: T("Search a user (name or ID)"),
    load: async (from, q) => {
      const r = await api.usersMediaStats({ from, limit: PAGE, search: q || undefined });
      return { items: r.users || [], next: r.next_token, total: r.total };
    },
    row: (u) => el("div", { class: "adm-row static", role: "listitem" },
      el("span", { class: "adm-main" }, el("b", {}, u.displayname || u.user_id), el("small", {}, u.user_id)),
      el("small", { class: "adm-meta" }, `${tp(u.media_count || 0, "{0} file", "{0} files")} · ${humanSize(u.media_length, units)}`)),
  });
  const rooms = ((await api.roomsDatabaseStats().catch(() => ({ rooms: [] }))).rooms || []).sort((a, b) => b.estimated_size - a.estimated_size).slice(0, 20);
  put(roomsBox, ...rooms.map((r) => {
    const row = el("div", { class: "adm-row static" }, el("span", { class: "adm-main" }, el("b", {}, r.room_id), el("small", {}, "")), el("small", { class: "adm-meta" }, humanSize(r.estimated_size, units)));
    api.getRoom(r.room_id).then((d) => { if (d.name || d.canonical_alias) { row.querySelector("b").textContent = d.name || d.canonical_alias; row.querySelector("small").textContent = r.room_id; } }).catch(() => {});
    return row;
  }), rooms.length ? null : el("div", { class: "tl-info" }, T("No result")));
}

// ---------- federation ----------
async function federationTab(view, api) {
  pagedList(view, {
    placeholder: T("Search a server"),
    load: async (from, q) => {
      const r = await api.listDestinations({ from, limit: PAGE, search: q || undefined });
      return { items: r.destinations || [], next: r.next_token, total: r.total };
    },
    row: (d) => {
      const down = !!d.failure_ts;
      return el("button", { class: "adm-row", role: "listitem", onclick: () => destinationDetail(view, api, d, () => federationTab(view, api)) },
        el("span", { class: "adm-main" }, el("b", {}, d.destination), el("small", {}, down ? T("Unreachable since {0}", fmtDate(d.failure_ts)) : T("Reachable"))),
        el("span", { class: "adm-badges" }, badge(down ? "unreachable" : "reachable")));
    },
  });
}

async function destinationDetail(view, api, d, back) {
  put(view, el("div", { class: "tl-info" }, T("Loading…")));
  const rooms = (await api.destinationRooms(d.destination).catch(() => ({ rooms: [] }))).rooms || [];
  put(view, 
    el("button", { class: "btn small secondary adm-back", onclick: back }, "← " + T("Federation")),
    el("div", { class: "adm-head" }, el("h3", {}, d.destination), el("span", { class: "adm-badges" }, badge(d.failure_ts ? "unreachable" : "reachable"))),
    el("div", { class: "adm-fields" },
      el("div", {}, el("b", {}, T("Last failure")), " ", fmtDate(d.failure_ts)),
      el("div", {}, el("b", {}, T("Next attempt")), " ", d.retry_last_ts && d.retry_interval ? fmtDate(d.retry_last_ts + d.retry_interval) : "—")),
    el("div", { class: "cb-actions" }, el("button", { class: "btn small primary", disabled: !d.failure_ts, onclick: async () => {
      try { await api.resetDestination(d.destination); toast(T("Connection retried."), "ok"); } catch (e) { toast(errText(e), true); }
    } }, T("Retry now"))),
    el("h4", {}, T("Shared rooms"), " ", el("small", {}, String(rooms.length))),
    el("div", { class: "adm-list" }, ...rooms.slice(0, 200).map((r) => el("div", { class: "adm-row static" }, el("span", { class: "adm-main" }, el("small", {}, r.room_id)))),
      rooms.length ? null : el("div", { class: "tl-info" }, T("No room"))));
}

// ---------- registration tokens ----------
async function tokensTab(view, api) {
  if (mas) return masTokensTab(view);
  const r = await api.listRegistrationTokens();
  const reload = () => tokensTab(view, api).catch((e) => toast(errText(e), true));
  const rows = (r.registration_tokens || []).map((t) => el("div", { class: "adm-row static" },
    el("span", { class: "adm-main" }, el("b", { class: "adm-token" }, t.token),
      el("small", {}, [T("{0} used", t.completed ?? 0) + (t.uses_allowed !== null && t.uses_allowed !== undefined ? " / " + t.uses_allowed : ""),
        t.pending ? T("{0} in progress", t.pending) : null, t.expiry_time ? T("expires {0}", fmtDate(t.expiry_time)) : T("no expiry")].filter(Boolean).join(" · "))),
    t.expiry_time && t.expiry_time < Date.now() ? badge("expired") : null,
    el("button", { class: "btn small secondary", onclick: async () => { await navigator.clipboard.writeText(t.token); toast(T("Token copied."), "ok"); } }, T("Copy")),
    el("button", { class: "btn small secondary-danger", onclick: async () => {
      if (!(await confirmModal(T("Delete the token"), T("The token {0} can no longer be used to create an account.", t.token), T("Delete"), true))) return;
      try { await api.deleteRegistrationToken(t.token); reload(); } catch (e) { toast(errText(e), true); }
    } }, T("Delete"))));
  put(view, 
    el("div", { class: "adm-bar" }, el("small", { class: "adm-count" }, T("Tokens allow creating an account when the server requires one.")),
      el("button", { class: "btn small primary", onclick: async () => { if (await createToken(api)) reload(); } }, T("Create a token"))),
    el("div", { class: "adm-list" }, ...rows, rows.length ? null : el("div", { class: "tl-info" }, T("No token"))));
}

async function createToken(api) {
  const token = el("input", { placeholder: T("Optional (random)"), "aria-label": T("Token") });
  const uses = el("input", { type: "number", min: "1", placeholder: T("Unlimited"), "aria-label": T("Number of uses") });
  const expiry = el("input", { type: "date", "aria-label": T("Expiry date") });
  const ok = await modal(T("Create a token"), [
    el("label", {}, T("Token"), token, el("div", { class: "hint" }, T("Letters, digits, . _ ~ - only."))),
    el("label", {}, T("Number of uses"), uses),
    el("label", {}, T("Expiry date"), expiry),
  ], [[T("Cancel"), "secondary", null], [T("Create"), "primary", () => (!token.value.trim() || /^[A-Za-z0-9._~-]{1,64}$/.test(token.value.trim()) ? true : (toast(T("Letters, digits, . _ ~ - only."), true), KEEP))]]);
  if (!ok) return false;
  try {
    if (!api) {                                                 // MAS token
      const t = await mas.createRegistrationToken({
        ...(token.value.trim() ? { token: token.value.trim() } : {}),
        ...(+uses.value > 0 ? { usage_limit: Math.floor(+uses.value) } : {}),
        ...(expiry.value ? { expires_at: new Date(expiry.value + "T23:59:59").toISOString() } : {}),
      });
      toast(T("Token created: {0}", t.token), "ok");
      return true;
    }
    const t = await api.createRegistrationToken({
      ...(token.value.trim() ? { token: token.value.trim() } : {}),
      ...(+uses.value > 0 ? { uses_allowed: Math.floor(+uses.value) } : {}),
      ...(expiry.value ? { expiry_time: new Date(expiry.value + "T23:59:59").getTime() } : {}),
    });
    toast(T("Token created: {0}", t.token), "ok");
    return true;
  } catch (e) { toast(errText(e), true); return false; }
}

async function purgeHistory(api, roomId) {
  const date = el("input", { type: "date", value: new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), "aria-label": T("Before") });
  const local = el("input", { type: "checkbox" });
  const ok = await modal(T("Purge the history"), [
    el("label", {}, T("Delete the messages sent before"), date),
    el("label", { class: "check" }, local, el("span", {}, T("Also the messages of this server's users"), el("div", { class: "hint" }, T("Otherwise only messages from other servers are purged.")))),
    el("p", { class: "hint" }, T("This cannot be undone.")),
  ], [[T("Cancel"), "secondary", null], [T("Purge"), "danger", () => (date.value ? true : KEEP)]]);
  if (!ok) return false;
  const { purge_id } = await api.purgeHistory(roomId, new Date(date.value + "T00:00:00").getTime(), local.checked);
  toast(T("Purge started."), "ok");
  waitTask(() => api.purgeStatus(purge_id), T("History purged."));
}

async function deleteRoom(api, roomId) {
  const block = el("input", { type: "checkbox", checked: true });
  const message = el("input", { placeholder: T("Optional"), "aria-label": T("Message to the members") });
  const ok = await modal(T("Delete the room"), [
    el("p", {}, T("All members are removed and the room's history is deleted from this server. This cannot be undone.")),
    el("label", {}, T("Message to the members"), message),
    el("label", { class: "check" }, block, el("span", {}, T("Block the room"), el("div", { class: "hint" }, T("Nobody on this server will be able to join it again.")))),
  ], [[T("Cancel"), "secondary", null], [T("Delete"), "danger", true]]);
  if (!ok) return false;
  const { delete_id } = await api.deleteRoom(roomId, { block: block.checked, purge: true, message: message.value.trim() || undefined });
  toast(T("Deletion started."), "ok");
  waitTask(() => api.deleteStatus(delete_id), T("Room deleted."));
}

/** Follows a background task (purge, deletion) and reports its end. */
function waitTask(status, doneText, tries = 60) {
  setTimeout(async () => {
    try {
      const s = await status();
      if (s.status === "complete") return toast(doneText, "ok");
      if (s.status === "failed") return toast(T("The operation failed: {0}", s.error || ""), true);
    } catch {}
    if (tries > 0) waitTask(status, doneText, tries - 1);
  }, 2000);
}

// ---------- MAS: sessions, e-mail addresses, identity provider links ----------
const SESSION_KINDS = [["compat", () => T("Password or single sign-on")], ["oauth2", () => T("Applications (OAuth 2.0)")], ["personal", () => T("Personal access tokens")], ["user", () => T("Browser sessions")]];

function masSections(masUser, reloadUser) {
  const box = el("div", {});
  const load = async () => {
    const [emails, links, providers, ...sessions] = await Promise.all([
      mas.emails(masUser.id).catch(() => ({ items: [] })), mas.links(masUser.id).catch(() => ({ items: [] })), mas.providers().catch(() => ({ items: [] })),
      ...SESSION_KINDS.map(([k]) => mas.sessions(k, masUser.id).catch(() => ({ items: [] }))),
    ]);
    const act = (label, cls, fn) => el("button", { class: "btn small " + cls, onclick: async () => { try { if ((await fn()) !== false) load(); } catch (e) { toast(errText(e), true); } } }, label);
    const providerName = (id) => providers.items.find((p) => p.id === id)?.human_name || providers.items.find((p) => p.id === id)?.issuer || id;
    const sessionRows = SESSION_KINDS.flatMap(([kind, label], i) => (sessions[i].items || []).map((x) => el("div", { class: "adm-row static" },
      el("span", { class: "adm-main" }, el("b", {}, x.human_name || x.device_id || x.client_id || x.id),
        el("small", {}, [label(), x.device_id ? T("device {0}", x.device_id) : null, x.last_active_at ? T("Last seen {0}", fmtDate(Date.parse(x.last_active_at))) : null, x.last_active_ip].filter(Boolean).join(" · "))),
      act(kind === "personal" ? T("Revoke") : T("End"), "secondary-danger", async () => {
        if (!(await confirmModal(T("End the session"), T("The device or application of this session is signed out."), T("End"), true))) return false;
        await mas.finishSession(kind, x.id);
      }))));
    put(box, 
      el("h4", {}, T("Active sessions"), " ", el("small", {}, String(sessionRows.length))),
      el("div", { class: "adm-list" }, ...sessionRows, sessionRows.length ? null : el("div", { class: "tl-info" }, T("No active session"))),
      el("h4", {}, T("E-mail addresses")),
      el("div", { class: "adm-list" }, ...emails.items.map((m) => el("div", { class: "adm-row static" }, el("span", { class: "adm-main" }, el("b", {}, m.email)),
        act(T("Remove"), "secondary-danger", async () => { if (!(await confirmModal(T("Remove the address"), m.email, T("Remove"), true))) return false; await mas.deleteEmail(m.id); }))),
        emails.items.length ? null : el("div", { class: "tl-info" }, T("No address"))),
      el("div", { class: "cb-actions" }, act(T("Add an address"), "secondary", async () => {
        const input = el("input", { type: "email", "aria-label": T("E-mail address") });
        const ok = await modal(T("Add an address"), el("label", {}, T("E-mail address"), input), [[T("Cancel"), "secondary", null], [T("Add"), "primary", () => (/^\S+@\S+\.\S+$/.test(input.value.trim()) ? true : KEEP)]]);
        if (!ok) return false;
        await mas.addEmail(masUser.id, input.value.trim());
      })),
      el("h4", {}, T("Identity provider links")),
      el("div", { class: "adm-list" }, ...links.items.map((l) => el("div", { class: "adm-row static" },
        el("span", { class: "adm-main" }, el("b", {}, providerName(l.provider_id)), el("small", {}, l.human_account_name || l.subject)),
        act(T("Remove"), "secondary-danger", async () => {
          if (!(await confirmModal(T("Remove the link"), T("The account can no longer sign in with {0} until linked again.", providerName(l.provider_id)), T("Remove"), true))) return false;
          await mas.deleteLink(l.id);
        }))),
        links.items.length ? null : el("div", { class: "tl-info" }, T("No link"))));
  };
  load().catch((e) => put(box, el("div", { class: "error" }, errText(e))));
  return box;
}

// ---------- advanced user settings (Synapse) ----------
function advancedSection(api, userId) {
  const box = el("div", { class: "adm-fields" });
  const load = async () => {
    const [rl, feats] = await Promise.all([api.getRatelimit(userId).catch(() => ({})), api.getExperimentalFeatures(userId).catch(() => null)]);
    const custom = rl.messages_per_second !== undefined;
    const rate = !custom ? T("Server default") : rl.messages_per_second === 0 && rl.burst_count === 0 ? T("No limit") : T("{0} messages per second, bursts of {1}", rl.messages_per_second, rl.burst_count);
    const features = Object.entries(feats?.features || {});
    put(box, 
      el("div", { class: "adm-bar" }, el("span", {}, el("b", {}, T("Rate limit")), " ", rate),
        el("button", { class: "btn small secondary", onclick: () => editRatelimit(api, userId, rl).then((c) => c && load()) }, T("Change")),
        custom ? el("button", { class: "btn small secondary", onclick: async () => { try { await api.clearRatelimit(userId); load(); } catch (e) { toast(errText(e), true); } } }, T("Server default")) : null),
      features.length ? el("div", {}, el("b", {}, T("Experimental features")), el("div", { class: "adm-features" }, ...features.map(([k, on]) => {
        const cb = el("input", { type: "checkbox", checked: !!on, "aria-label": k });
        cb.addEventListener("change", async () => {
          try { await api.setExperimentalFeatures(userId, { [k]: cb.checked }); toast(T("Saved."), "ok"); }
          catch (e) { cb.checked = !cb.checked; toast(errText(e), true); }
        });
        return el("label", { class: "check" }, cb, el("span", {}, k));
      }))) : null,
      el("div", { class: "adm-bar" }, el("button", { class: "btn small secondary", onclick: () => showAccountData(api, userId) }, T("Account data (read only)"))));
  };
  load().catch((e) => put(box, el("div", { class: "error" }, errText(e))));
  return box;
}

async function editRatelimit(api, userId, rl) {
  const mps = el("input", { type: "number", min: "0", step: "0.1", value: String(rl.messages_per_second ?? ""), "aria-label": T("Messages per second") });
  const burst = el("input", { type: "number", min: "0", step: "1", value: String(rl.burst_count ?? ""), "aria-label": T("Burst") });
  const ok = await modal(T("Rate limit"), [
    el("p", { class: "hint" }, T("0 and 0: no limit at all (bots, bridges).")),
    el("label", {}, T("Messages per second"), mps), el("label", {}, T("Burst"), burst),
  ], [[T("Cancel"), "secondary", null], [T("Save"), "primary", () => (mps.value !== "" && burst.value !== "" ? true : KEEP)]]);
  if (!ok) return false;
  try { await api.setRatelimit(userId, Math.max(0, +mps.value), Math.max(0, Math.floor(+burst.value))); return true; }
  catch (e) { toast(errText(e), true); return false; }
}

async function showAccountData(api, userId) {
  const r = await api.accountData(userId).catch((e) => ({ error: errText(e) }));
  modal(T("Account data of {0}", userId), [
    el("p", { class: "hint" }, T("Settings stored by the applications. Encryption secrets stay encrypted.")),
    el("pre", { class: "adm-json" }, r.error || JSON.stringify(r.account_data || r, null, 2)),
  ], [[T("Close"), "secondary", null]], { wide: true });
}

// ---------- room history viewer ----------
function eventText(e) {
  if (e.unsigned?.redacted_because || (e.type === "m.room.message" && !e.content?.msgtype)) return T("(deleted)");
  if (e.type === "m.room.encrypted") return T("(encrypted message)");
  if (e.type === "m.room.message" || e.type === "m.sticker") return (e.content?.msgtype && e.content.msgtype !== "m.text" ? `[${e.content.msgtype}] ` : "") + (e.content?.body || "");
  if (e.type === "m.room.member") return `${e.content?.membership || ""} ${e.state_key || ""}`.trim();
  return e.state_key !== undefined ? `${e.type} ${e.state_key}`.trim() : e.type;
}

async function roomHistory(api, roomId, title) {
  const list = el("div", { class: "adm-list adm-history" });
  const date = el("input", { type: "datetime-local", "aria-label": T("Go to a date") });
  let older = null, newer = null;
  const line = (e) => el("div", { class: "adm-row static" },
    el("small", { class: "adm-meta" }, fmtDate(e.origin_server_ts)),
    el("span", { class: "adm-main" }, el("b", {}, e.sender), el("span", { class: "adm-ev" }, eventText(e))));
  const olderBtn = el("button", { class: "btn small secondary" }, "↑ " + T("Older"));
  const newerBtn = el("button", { class: "btn small secondary" }, T("Newer") + " ↓");
  const sync = () => { olderBtn.disabled = !older; newerBtn.disabled = !newer; };
  const latest = async () => {
    const r = await api.roomMessages(roomId, { dir: "b" });
    put(list, ...(r.chunk || []).slice().reverse().map(line));
    older = (r.chunk || []).length ? r.end : null; newer = null; sync();
    list.scrollTop = list.scrollHeight;
  };
  olderBtn.addEventListener("click", async () => {
    const r = await api.roomMessages(roomId, { from: older, dir: "b" });
    list.prepend(...(r.chunk || []).slice().reverse().map(line));
    older = (r.chunk || []).length ? r.end : null; sync();
  });
  newerBtn.addEventListener("click", async () => {
    const r = await api.roomMessages(roomId, { from: newer, dir: "f" });
    list.append(...(r.chunk || []).map(line));
    newer = (r.chunk || []).length ? r.end : null; sync();
  });
  date.addEventListener("change", async () => {
    if (!date.value) return;
    try {
      const { event_id } = await api.timestampToEvent(roomId, new Date(date.value).getTime(), "f");
      const c = await api.roomContext(roomId, event_id);
      put(list, ...(c.events_before || []).slice().reverse().map(line), line(c.event), ...(c.events_after || []).map(line));
      older = c.start; newer = c.end; sync();
      list.children[(c.events_before || []).length]?.scrollIntoView({ block: "center" });
    } catch (e) { toast(errText(e), true); }
  });
  modal(T("History of {0}", title), [
    el("div", { class: "adm-bar" }, el("label", {}, T("Go to a date"), date), olderBtn, newerBtn),
    el("p", { class: "hint" }, T("As stored by the server: messages of encrypted rooms cannot be read.")),
    list,
  ], [[T("Latest messages"), "secondary", () => { latest().catch((e) => toast(errText(e), true)); return KEEP; }], [T("Close"), "secondary", null]], { wide: true });
  latest().catch((e) => put(list, el("div", { class: "error" }, errText(e))));
}

// ---------- space hierarchy ----------
async function spaceTree(api, roomId, depth = 0, seen = new Set()) {
  seen.add(roomId);
  const state = (await api.roomState(roomId).catch(() => ({ state: [] }))).state || [];
  const children = state.filter((e) => e.type === "m.space.child" && Array.isArray(e.content?.via) && e.content.via.length && !seen.has(e.state_key)).slice(0, 100);
  const ul = el("ul", { class: "adm-tree" });
  for (const c of children) {
    seen.add(c.state_key);
    const info = await api.getRoom(c.state_key).catch(() => null);
    const li = el("li", {}, el("b", {}, info?.name || info?.canonical_alias || c.state_key), " ",
      info ? el("small", {}, info.room_type === "m.space" ? T("space") : tp(info.joined_members || 0, "{0} member", "{0} members")) : el("small", {}, T("(not on this server)")));
    if (info?.room_type === "m.space" && depth < 3) li.append(await spaceTree(api, c.state_key, depth + 1, seen));
    ul.append(li);
  }
  if (!children.length) ul.append(el("li", {}, el("small", {}, T("Empty space"))));
  return ul;
}

// ---------- registration tokens: MAS ----------
async function masTokensTab(view) {
  const r = await mas.registrationTokens();
  const reload = () => masTokensTab(view).catch((e) => toast(errText(e), true));
  const act = (label, cls, fn) => el("button", { class: "btn small " + cls, onclick: async () => { try { await fn(); reload(); } catch (e) { toast(errText(e), true); } } }, label);
  const rows = r.items.map((t) => el("div", { class: "adm-row static" },
    el("span", { class: "adm-main" }, el("b", { class: "adm-token" }, t.token),
      el("small", {}, [T("{0} used", t.times_used ?? 0) + (t.usage_limit !== null && t.usage_limit !== undefined ? " / " + t.usage_limit : ""),
        t.expires_at ? T("expires {0}", fmtDate(Date.parse(t.expires_at))) : T("no expiry")].join(" · "))),
    t.revoked_at ? badge("revoked") : !t.valid ? badge("expired") : null,
    el("button", { class: "btn small secondary", onclick: async () => { await navigator.clipboard.writeText(t.token); toast(T("Token copied."), "ok"); } }, T("Copy")),
    t.revoked_at ? act(T("Restore"), "secondary", () => mas.revokeRegistrationToken(t.id, false))
      : act(T("Revoke"), "secondary-danger", async () => {
        if (await confirmModal(T("Revoke the token"), T("The token {0} can no longer be used to create an account.", t.token), T("Revoke"), true)) await mas.revokeRegistrationToken(t.id, true);
      })));
  put(view, 
    el("div", { class: "adm-bar" }, el("small", { class: "adm-count" }, T("Tokens allow creating an account when the server requires one.")),
      el("button", { class: "btn small primary", onclick: async () => { if (await createToken(null)) reload(); } }, T("Create a token"))),
    el("div", { class: "adm-list" }, ...rows, rows.length ? null : el("div", { class: "tl-info" }, T("No token"))));
}
