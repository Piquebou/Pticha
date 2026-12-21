// End-to-end test setup: test users and rooms on a real Matrix server.
// Variables: PTICHA_E2E_HS (server address, default http://localhost:8008)
//            PTICHA_E2E_SECRET (Synapse registration_shared_secret, to create the test accounts)
import { createHmac, randomBytes } from "node:crypto";

export const PASSWORD = "E2e-" + randomBytes(9).toString("base64url");

async function api(hs, method, path, { token, body } = {}) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = await fetch(hs + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429) { const j = await r.json().catch(() => ({})); await new Promise((res) => setTimeout(res, (j.retry_after_ms || 500) + 50)); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(j)}`);
    return j;
  }
  throw new Error("server rate limit");
}

async function register(hs, secret, user, admin = false) {
  const { nonce } = await api(hs, "GET", "/_synapse/admin/v1/register");
  const mac = createHmac("sha1", secret).update([nonce, user, PASSWORD, admin ? "admin" : "notadmin"].join("\0")).digest("hex");
  const r = await api(hs, "POST", "/_synapse/admin/v1/register", { body: { nonce, username: user, password: PASSWORD, admin, mac } });
  return { userId: r.user_id, token: r.access_token, name: user };
}

export default async function setup({ provide }) {
  const hs = (process.env.PTICHA_E2E_HS || "http://localhost:8008").replace(/\/$/, "");
  const secret = process.env.PTICHA_E2E_SECRET;
  if (!secret) throw new Error("PTICHA_E2E_SECRET missing: registration_shared_secret of the test Synapse server.");
  await api(hs, "GET", "/_matrix/client/versions");

  // Unique accounts on every run: no side effect from a previous run
  const run = "e2e" + Date.now().toString(36);
  const [alice, bob, carol, dave] = await Promise.all(["alice", "bob", "carol", "dave"].map((n) => register(hs, secret, `${run}_${n}`)));
  const q = encodeURIComponent;
  const send = (u, roomId, content) => api(hs, "PUT", `/_matrix/client/v3/rooms/${q(roomId)}/send/m.room.message/${randomBytes(8).toString("hex")}`, { token: u.token, body: content });

  // Team room: bob, alice, carol
  const general = (await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: bob.token, body: { name: `team-${run}`, topic: "Test room", preset: "private_chat", invite: [alice.userId, carol.userId] } })).room_id;
  for (const u of [alice, carol]) await api(hs, "POST", `/_matrix/client/v3/join/${q(general)}`, { token: u.token, body: {} });
  await send(bob, general, { msgtype: "m.text", body: "Hello team" });
  // Room with carol only, with an unread mention
  const club = (await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: bob.token, body: { name: `club-${run}`, preset: "private_chat", invite: [carol.userId] } })).room_id;
  await api(hs, "POST", `/_matrix/client/v3/join/${q(club)}`, { token: carol.token, body: {} });
  await send(bob, club, { msgtype: "m.text", body: "Outing on Sunday" });
  await send(bob, club, { msgtype: "m.text", body: `${carol.name} can you confirm?`, "m.mentions": { user_ids: [carol.userId] },
    format: "org.matrix.custom.html", formatted_body: `<a href="https://matrix.to/#/${carol.userId}">${carol.name}</a> can you confirm?` });

  // Direct message bob → alice (declared as such in m.direct, as Matrix clients do)
  const dm = (await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: bob.token, body: { preset: "trusted_private_chat", is_direct: true, invite: [alice.userId] } })).room_id;
  await api(hs, "POST", `/_matrix/client/v3/join/${q(dm)}`, { token: alice.token, body: {} });
  await api(hs, "PUT", `/_matrix/client/v3/user/${q(alice.userId)}/account_data/m.direct`, { token: alice.token, body: { [bob.userId]: [dm] } });
  await api(hs, "PUT", `/_matrix/client/v3/user/${q(bob.userId)}/account_data/m.direct`, { token: bob.token, body: { [alice.userId]: [dm] } });

  // dave: 100 rooms (10 encrypted), 20 of them with an unread message from bob — large list at start-up
  const many = [];
  for (let i = 0; i < 100; i += 10) {
    many.push(...await Promise.all(Array.from({ length: 10 }, async (_, k) => {
      const n = i + k;
      const body = { name: `room-${String(n).padStart(3, "0")}`, preset: "private_chat", ...(n < 20 ? { invite: [bob.userId] } : {}),
        ...(n % 10 === 9 ? { initial_state: [{ type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } }] } : {}) };
      const id = (await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: dave.token, body })).room_id;
      if (n < 20) {
        await api(hs, "POST", `/_matrix/client/v3/join/${q(id)}`, { token: bob.token, body: {} });
        if (n % 10 !== 9) await send(bob, id, { msgtype: "m.text", body: `news from room ${n}` });
      }
      return id;
    })));
  }

  // Welcome guide already seen for the test accounts (otherwise it would open in the middle of the scenarios);
  // erin, a new account without this data, is used to test the guide
  const erin = await register(hs, secret, `${run}_erin`);
  // frank: notifications turned off on the server by the tests (own account: does not disturb the others)
  const frank = await register(hs, secret, `${run}_frank`);
  const quiet = (await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: frank.token, body: { name: `quiet-${run}`, preset: "private_chat", invite: [bob.userId, carol.userId] } })).room_id;
  for (const u of [bob, carol]) await api(hs, "POST", `/_matrix/client/v3/join/${q(quiet)}`, { token: u.token, body: {} });
  await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: erin.token, body: { name: `lobby-${run}`, preset: "private_chat" } });
  // root: server administrator (administration panel)
  const root = await register(hs, secret, `${run}_root`, true);
  await api(hs, "POST", "/_matrix/client/v3/createRoom", { token: root.token, body: { name: `ops-${run}`, preset: "private_chat" } });
  // gina: spaces (her own space tree, created by the test)
  const gina = await register(hs, secret, `${run}_gina`);
  for (const u of [alice, bob, carol, dave, frank, root, gina]) await api(hs, "PUT", `/_matrix/client/v3/user/${q(u.userId)}/account_data/io.github.piquebou.pticha.welcome`, { token: u.token, body: { done: true, version: 1 } });

  provide("e2e", { hs, run, password: PASSWORD, users: { alice, bob, carol, dave, erin, frank, root, gina }, rooms: { general, club, dm, many, quiet } });
}
