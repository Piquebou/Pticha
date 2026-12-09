// Security: supply-chain audit rules (scripts/audit-osv.mjs)
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lockPackages, classify, report, workflowActions } from "../../scripts/audit-osv.mjs";

const TODAY = "2026-12-01";
const f = (pkg, id, severity) => ({ pkg, id, severity, summary: "summary" });

describe("dependency audit (OSV database)", () => {
  it("lists lockfile packages without duplicates, including nested and scoped ones", () => {
    const lock = { packages: {
      "": { name: "pticha", version: "1.0.0" },
      "node_modules/a": { version: "1.0.0" },
      "node_modules/b/node_modules/a": { version: "1.0.0" },
      "node_modules/b/node_modules/@x/c": { version: "2.0.0" },
      "node_modules/linked": { link: true, version: "0.0.1" },
    } };
    expect(lockPackages(lock)).toEqual([{ name: "@x/c", version: "2.0.0" }, { name: "a", version: "1.0.0" }]);
  });

  it("a malicious package always fails, even with an exception", () => {
    const r = classify([f("evil@1.0.0", "MAL-2026-1", undefined)], [{ id: "MAL-2026-1", package: "evil", reason: "x", expires: "2099-01-01" }], TODAY);
    expect(r.ok).toBe(false);
    expect(r.malicious).toHaveLength(1);
    expect(report(r, 1)).toContain("MALICIOUS PACKAGES");
  });

  it("critical or high vulnerability: failure, unless a justified and valid exception (last resort)", () => {
    expect(classify([f("tinypool@1.1.1", "GHSA-1", "CRITICAL")], [], TODAY).ok).toBe(false);
    expect(classify([f("x@1.0.0", "GHSA-2", "high")], [], TODAY).ok).toBe(false);
    const ex = [{ id: "GHSA-1", package: "tinypool", reason: "test tool only", expires: "2027-01-01" }];
    const r = classify([f("tinypool@1.1.1", "GHSA-1", "CRITICAL")], ex, TODAY);
    expect(r.ok).toBe(true);
    expect(r.excepted).toHaveLength(1);
  });

  it("an exception without justification, for another package or expired does not apply", () => {
    const hit = [f("tinypool@1.1.1", "GHSA-1", "CRITICAL")];
    expect(classify(hit, [{ id: "GHSA-1", package: "tinypool", expires: "2027-01-01" }], TODAY).ok).toBe(false);
    expect(classify(hit, [{ id: "GHSA-1", package: "other", reason: "x", expires: "2027-01-01" }], TODAY).ok).toBe(false);
    const r = classify([], [{ id: "GHSA-1", package: "tinypool", reason: "x", expires: "2026-11-30" }], TODAY);
    expect(r.ok).toBe(false);
    expect(r.expired).toHaveLength(1);
    expect(classify([], [{ id: "GHSA-1", package: "tinypool", reason: "x" }], TODAY).ok).toBe(false);   // no date
  });

  it("every known vulnerability blocks, whatever its severity (moderate, low, unrated)", () => {
    for (const sev of ["MODERATE", "LOW", undefined]) {
      const r = classify([f("minimatch@9.0.9", "GHSA-3", sev)], [], TODAY);
      expect(r.ok, String(sev)).toBe(false);
      expect(r.blocking).toHaveLength(1);
    }
    expect(report(classify([], [], TODAY), 0)).toContain("✔");
  });

  it("GitHub Actions: pinned to an exact commit with their version, otherwise an error", () => {
    const sha = "a".repeat(40);
    const { actions, errors } = workflowActions([`
      - uses: actions/checkout@${sha} # v7.0.1
      - uses: actions/checkout@${sha} # v7.0.1
      - uses: org/tool/subfolder@${sha} # v2
      - uses: ./local-action
      - uses: actions/setup-node@v4
      - uses: other/action@${sha}
    `]);
    expect(actions).toEqual([{ name: "actions/checkout", version: "7.0.1" }, { name: "org/tool", version: "2" }]);
    expect(errors).toHaveLength(2);
    expect(errors.join()).toMatch(/setup-node@v4: not pinned/);
    expect(errors.join()).toMatch(/other\/action.*: version missing/);
  });

  it("the repository workflows respect pinning", () => {
    const files = ["build.yml", "audit.yml"].map((f) => readFileSync(join(process.cwd(), ".github/workflows", f), "utf8"));
    const { actions, errors } = workflowActions(files);
    expect(errors).toEqual([]);
    expect(actions.length).toBeGreaterThan(0);
  });

  it("the repository exception file is valid (justified, dated, never a malicious package)", () => {
    const { exceptions } = JSON.parse(readFileSync(join(process.cwd(), ".osv-exceptions.json"), "utf8"));
    for (const e of exceptions) {
      expect(e.reason?.length).toBeGreaterThan(10);
      expect(e.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.id.startsWith("MAL-")).toBe(false);
    }
  });

  it("CI audits dependencies before any installation, and every day", () => {
    const wf = readFileSync(join(process.cwd(), ".github/workflows/build.yml"), "utf8");
    expect(wf).toMatch(/needs: \[?audit/);
    const audit = wf.slice(wf.indexOf("\n  audit:"), wf.indexOf("\n  tests:"));
    expect(audit).toContain("node scripts/audit-osv.mjs");
    expect(audit).not.toContain("npm ci");
    expect(readFileSync(join(process.cwd(), ".github/workflows/audit.yml"), "utf8")).toMatch(/schedule:/);
  });
});
