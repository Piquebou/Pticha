// Debug log: secrets never kept, bounded size, export
import { describe, it, expect, beforeEach, vi } from "vitest";
import { log, redact, getEntries, clear, subscribe, exportText, captureConsole } from "../../src/debuglog.js";

beforeEach(() => clear());

describe("debug log: secrets masked", () => {
  it("tokens, Authorization headers, passwords and authentication codes", () => {
    const text = redact('syt_YWxpY2U_abcdefghijklmn_123 mct_abcdefghijkl Bearer abc.def-ghi_jkl123 {"access_token":"secret1","password": "hunter22"} refresh_token=xyz123456 ?code=AbCd1234&state=xyz loginToken=zzzz');
    for (const s of ["YWxpY2U", "abcdefghijkl", "abc.def-ghi", "secret1", "hunter22", "xyz123456", "AbCd1234", "zzzz"]) expect(text).not.toContain(s);
    expect(text).toContain("syt_[hidden]");
  });
  it("entries are masked when stored, errors described", () => {
    log("error", "sync", new Error("failed with Bearer abcdefghijkl"), { access_token: "abcdefghijklmnop" });
    const [e] = getEntries();
    expect(e).toMatchObject({ level: "error", source: "sync" });
    expect(e.text).toContain("Error: failed with Bearer [hidden]");
    expect(e.text).not.toContain("abcdefghijklmnop");
  });
});

describe("debug log: behaviour", () => {
  it("bounded to the 1000 most recent entries; live listeners; export", () => {
    const seen = vi.fn();
    const stop = subscribe(seen);
    for (let i = 0; i < 1100; i++) log("info", "app", "n" + i);
    stop();
    log("info", "app", "after");
    expect(seen).toHaveBeenCalledTimes(1100);
    const all = getEntries();
    expect(all).toHaveLength(1000);
    expect(all[0].text).toBe("n101");
    expect(exportText(all.slice(-1), "header")).toMatch(/^header\n\n\d{4}-\d\d-\d\dT.* INFO  \[app\] after\n$/);
  });
  it("console warnings and errors are captured, once", () => {
    const target = { console: { warn: vi.fn(), error: vi.fn() }, addEventListener: vi.fn() };
    captureConsole(target); captureConsole(target);
    target.console.warn("careful", "syt_abcdefghijklmnop");
    expect(getEntries().at(-1)).toMatchObject({ level: "warn", text: "careful syt_[hidden]" });
    expect(target.addEventListener).toHaveBeenCalledTimes(2);
  });
});
