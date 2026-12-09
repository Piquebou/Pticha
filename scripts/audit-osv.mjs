// Supply-chain audit: checks every package of package-lock.json against the OSV database
// (https://osv.dev), which lists malicious packages (MAL-… identifiers) and known vulnerabilities.
// Only reads the lockfile: can (and must) run BEFORE "npm ci", so that a hijacked package is
// detected before its install scripts run.
//
// Rules (security is mandatory: every known vulnerability must be fixed):
//  - malicious package (MAL-…) ............... failure, no exception possible
//  - vulnerability, whatever its severity .... failure, unless a justified, unexpired exception (last resort)
//  - expired exception ........................ failure (forces a review)
// Exceptions: .osv-exceptions.json file (id, package, reason, expiry date).
import { readFileSync, readdirSync, appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const OSV = "https://api.osv.dev/v1";

/** Unique packages (name, version) of the npm lockfile (v2/v3). */
export function lockPackages(lock) {
  const seen = new Map();
  for (const [path, meta] of Object.entries(lock.packages || {})) {
    if (!path || !meta.version || meta.link) continue;
    const name = meta.name || path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    seen.set(`${name}@${meta.version}`, { name, version: meta.version });
  }
  return [...seen.values()].sort((a, b) => (a.name + a.version).localeCompare(b.name + b.version));
}

/**
 * GitHub Actions used by the workflows: "uses: owner/repo@<sha40> # vX.Y.Z".
 * An action not pinned to an exact commit (or without a version comment) is an error.
 */
export function workflowActions(texts) {
  const actions = new Map(), errors = [];
  for (const text of texts) {
    for (const m of text.matchAll(/^[ \t]*-?[ \t]*uses:[ \t]*([^\s#]+)[ \t]*(?:#[ \t]*v?([\w.-]+))?/gm)) {
      const [, ref, version] = m;
      if (ref.startsWith("./") || ref.startsWith("docker://")) continue;
      const [name, sha] = ref.split("@");
      if (!/^[0-9a-f]{40}$/.test(sha || "")) { errors.push(`${ref}: not pinned to an exact commit`); continue; }
      if (!version) { errors.push(`${ref}: version missing in a comment (# vX.Y.Z)`); continue; }
      actions.set(`${name}@${version}`, { name: name.split("/").slice(0, 2).join("/"), version });
    }
  }
  return { actions: [...actions.values()], errors };
}

/**
 * Classifies the findings.
 * @param findings [{ pkg: "nom@version", id, severity, summary }]
 * @param exceptions [{ id, package, reason, expires: "AAAA-MM-JJ" }]
 * @param today "AAAA-MM-JJ"
 */
export function classify(findings, exceptions = [], today = new Date().toISOString().slice(0, 10)) {
  const out = { malicious: [], blocking: [], excepted: [], expired: [] };
  for (const ex of exceptions) if (!ex.expires || ex.expires < today) out.expired.push(ex);
  for (const f of findings) {
    const name = f.pkg.slice(0, f.pkg.lastIndexOf("@"));
    if (f.id.startsWith("MAL-")) { out.malicious.push(f); continue; }
    const ex = exceptions.find((e) => e.id === f.id && e.package === name && e.reason && e.expires >= today);
    (ex ? out.excepted : out.blocking).push(f);
  }
  out.ok = !out.malicious.length && !out.blocking.length && !out.expired.length;
  return out;
}

/** Report text (Markdown, also readable in a console). */
export function report(r, total) {
  const line = (f) => `- \`${f.pkg}\` — ${f.id} [${f.severity || "unrated"}] ${f.summary || ""}`.trimEnd();
  const parts = [`### Dependency audit (OSV database) — ${total} packages checked`];
  if (r.malicious.length) parts.push("**MALICIOUS PACKAGES** (do not install, rotate exposed secrets):", ...r.malicious.map(line));
  if (r.blocking.length) parts.push("**Known vulnerabilities** (to fix):", ...r.blocking.map(line));
  if (r.expired.length) parts.push("**Expired exceptions** (to review):", ...r.expired.map((e) => `- ${e.id} (${e.package}) — expired on ${e.expires}`));
  if (r.excepted.length) parts.push("Accepted vulnerabilities (justified exception):", ...r.excepted.map(line));
  parts.push(r.ok ? "✔ No malicious package and no known vulnerability." : "✖ Audit failed.");
  return parts.join("\n");
}

async function post(url, body) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`OSV ${res.status}`);
  return res.json();
}

/** Queries OSV; returns [{ pkg, id, severity, summary }]. */
export async function query(pkgs) {
  const hits = [];
  for (let i = 0; i < pkgs.length; i += 500) {
    const chunk = pkgs.slice(i, i + 500);
    const { results } = await post(`${OSV}/querybatch`, { queries: chunk.map((p) => ({ package: { name: p.name, ecosystem: p.ecosystem || "npm" }, version: p.version })) });
    results.forEach((r, j) => (r.vulns || []).forEach((v) => hits.push({ pkg: `${chunk[j].name}@${chunk[j].version}`, id: v.id })));
  }
  const details = new Map();
  for (const id of new Set(hits.map((h) => h.id))) {
    const res = await fetch(`${OSV}/vulns/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`OSV ${res.status} (${id})`);
    const d = await res.json();
    details.set(id, { severity: d.database_specific?.severity, summary: (d.summary || "").slice(0, 120) });
  }
  return hits.map((h) => ({ ...h, ...details.get(h.id) }));
}

async function main() {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  let exceptions = [];
  try { exceptions = JSON.parse(readFileSync(".osv-exceptions.json", "utf8")).exceptions || []; } catch (e) { if (e.code !== "ENOENT") throw e; }
  const wf = workflowActions(readdirSync(".github/workflows").filter((f) => /\.ya?ml$/.test(f)).map((f) => readFileSync(`.github/workflows/${f}`, "utf8")));
  const pkgs = [...lockPackages(lock), ...wf.actions.map((a) => ({ ...a, ecosystem: "GitHub Actions" }))];
  const r = classify(await query(pkgs), exceptions);
  for (const e of wf.errors) r.blocking.push({ pkg: "workflow", id: "PINNING", severity: "HIGH", summary: e });
  r.ok = r.ok && !wf.errors.length;
  const text = report(r, pkgs.length).replace(" packages checked", ` npm packages and GitHub Actions checked (${wf.actions.length} actions)`);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
  process.exitCode = r.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((e) => { console.error("Audit impossible (OSV database unreachable?):", e.message); process.exitCode = 2; });
}
