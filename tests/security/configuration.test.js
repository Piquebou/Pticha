// @vitest-environment node
// Security configuration checked in the code: any regression (protection removed by mistake) fails the test
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const main = read("main.js");
const preload = read("preload.js");
const html = read("renderer/index.html");
const pkg = JSON.parse(read("package.json"));
const workflow = read(".github/workflows/build.yml");

describe("Electron window", () => {
  it("isolation, sandbox, no Node.js or webview in the interface", () => {
    expect(main).toMatch(/contextIsolation:\s*true/);
    expect(main).toMatch(/nodeIntegration:\s*false/);
    expect(main).toMatch(/sandbox:\s*true/);
    expect(main).toMatch(/webviewTag:\s*false/);
    expect(main).not.toMatch(/webSecurity:\s*false/);
    expect(main).not.toMatch(/allowRunningInsecureContent:\s*true/);
    expect(main).not.toMatch(/enableRemoteModule/);
  });
  it("navigation limited to the application, new windows refused, webviews blocked", () => {
    expect(main).toMatch(/setWindowOpenHandler\([\s\S]*?action:\s*"deny"/);
    expect(main).toMatch(/"will-navigate"[\s\S]*?preventDefault/);
    expect(main).toMatch(/"will-attach-webview",\s*\(e\)\s*=>\s*e\.preventDefault\(\)/);
  });
  it("every page of the application, whatever its window: no new window, no webview, no navigation or redirect outside", () => {
    const guard = main.slice(main.indexOf('app.on("web-contents-created"'), main.indexOf('app.on("second-instance"'));
    expect(guard).toMatch(/"will-attach-webview", \(e\) => e\.preventDefault\(\)/);
    expect(guard).toMatch(/"will-navigate", \(e, url\) => \{ if \(!allowedPage\(url\)\) e\.preventDefault\(\); \}/);
    expect(guard).toMatch(/"will-redirect", \(e, url\) => \{ if \(!allowedPage\(url\)\) e\.preventDefault\(\); \}/);
    expect(guard).toMatch(/setWindowOpenHandler\(\(\) => \(\{ action: "deny" \}\)\)/);
  });
  it("administrator policies: the system's reg.exe by its full path, never one found in the current folder or the PATH", () => {
    expect(main).toMatch(/execFileSync\(path\.join\(process\.env\.SystemRoot \|\| "C:\\\\Windows", "System32", "reg\.exe"\)/);
    expect(main).not.toMatch(/execFileSync\("reg"/);
  });
  it("sign-in return page: no script, no frame, no content sniffing", () => {
    expect(main).toMatch(/"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"/);
    expect(main).toMatch(/"X-Content-Type-Options": "nosniff"/);
  });
  it("permissions filtered (request and check)", () => {
    expect(main).toMatch(/setPermissionRequestHandler\([\s\S]{0,500}?isAllowedPermission\(permission\)/);
    // microphone: sound only, from the main window, just after a recording was started, one request only
    expect(main).toMatch(/const ok = isAudioOnlyRequest\(permission, details\) && !!win && wc === win\.webContents && Date\.now\(\) < micArmedUntil;\s*micArmedUntil = 0;/);
    expect(main).toMatch(/handle\("mic-arm", \(\) => \{ micArmedUntil = Date\.now\(\) \+ 10000; return true; \}\)/);
    expect(main).toMatch(/setPermissionCheckHandler\([\s\S]{0,80}?isAllowedPermission\(permission\)/);
  });
  it("internal protocol checked by resolveAppPath", () => {
    expect(main).toMatch(/protocol\.handle\("app"[\s\S]*?resolveAppPath\(root, req\.url\)/);
  });
  it("every internal message goes through the origin check", () => {
    const direct = [...main.matchAll(/ipcMain\.(handle|on)\("([^"]+)"/g)].map((m) => m[2]);
    // only through the handle()/on() functions that check the origin; "flushed" (end of the save on exit,
    // registered outside the start-up block) checks itself that it comes from the main window
    expect(direct).toEqual(["flushed"]);
    expect(main).toMatch(/const done = \(e\) => \{ if \(!!win && e\?\.sender === win\.webContents && e\.senderFrame === e\.sender\.mainFrame\) finish\(\); \};/);
    expect(main).toMatch(/const handle = \(ch, fn\) => ipcMain\.handle\(ch, \(e, \.\.\.a\) => \{ if \(!trusted\(e\)\)/);
    expect(main).toMatch(/const on = \(ch, fn\) => ipcMain\.on\(ch, \(e, \.\.\.a\) => \{ if \(trusted\(e\)\)/);
  });
  it("the API exposed to the interface is limited to the expected list", () => {
    const exposed = preload.slice(preload.indexOf("exposeInMainWorld"));
    const keys = [...exposed.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]).sort();
    expect(keys).toEqual(["appVersion", "armMicrophone", "checkUpdate", "focus", "getAutostart", "localKey", "loopbackCancel", "loopbackStart", "loopbackWait", "notify", "onFlush", "onNotificationClick", "onNotificationRead", "onNotificationReply", "openChangelog", "openExternal", "platform", "policies", "setAutostart", "setCloseToTray", "setLanguage", "setTheme", "setUnread", "setZoom"]);
    // setZoom: bounded zoom factor (0.5 to 2), no other action possible
    expect(preload).toMatch(/setZoom: \(factor\) => \{ const f = Number\(factor\); if \(f >= 0\.5 && f <= 2\) webFrame\.setZoomFactor\(f\); \}/);
    // setCloseToTray: only a boolean is sent (also validated in the main process)
    expect(preload).toMatch(/setCloseToTray: \(enabled\) => ipcRenderer.send\("set-close-to-tray", enabled === true\)/);
    // the ipcRenderer object is never exposed as is (only specific functions)
    expect(exposed).not.toMatch(/:\s*ipcRenderer\s*[,}\n]/);
    expect(exposed).not.toMatch(/\bipcRenderer\s*[,}]\s*$/m);
    expect(preload).not.toMatch(/require\("(fs|child_process|shell)"\)/);
  });
  it("the authentication return server only listens on 127.0.0.1", () => {
    expect(main).toMatch(/server\.listen\(0, "127\.0\.0\.1"/);
  });
});

describe("quick-reply window", () => {
  const popupPreload = read("notify-preload.js");
  const popupHtml = read("renderer/notify.html");
  it("its preload exposes only its four actions and receives notifications; no Node.js, no other channel", () => {
    const exposed = popupPreload.slice(popupPreload.indexOf("exposeInMainWorld"));
    expect([...exposed.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]).sort()).toEqual(["onAdd", "open", "read", "reply", "size"]);
    expect([...popupPreload.matchAll(/ipcRenderer\.(?:send|on)\("([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(["popup-add", "popup-open", "popup-read", "popup-reply", "popup-size"]);
    expect(popupPreload).not.toMatch(/require\("(fs|child_process|shell)"\)/);
  });
  it("strict CSP: own script only, nothing loaded from elsewhere, texts inserted as text", () => {
    const csp = popupHtml.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("connect-src 'none'");
    expect(read("renderer/notify.js")).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
  });
  it("the main process: sandboxed window, main-window channels refused to it, its own channels refused to others", () => {
    expect(main).toMatch(/notify-preload\.js"\), contextIsolation: true, nodeIntegration: false, sandbox: true/);
    expect(main).toMatch(/const trusted = \(e\) => .* && e\.sender === win\.webContents;/);
    expect(main).toMatch(/const fromPopup = \(ch, fn\) => ipcMain\.on\(ch, \(e, \.\.\.a\) => \{ if \(popup && !popup\.isDestroyed\(\) && e\.sender === popup\.webContents/);
    expect(main).toMatch(/const d = cleanNotification\(raw\);/);
  });
});

describe("content security policy (CSP)", () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const directive = (name) => (csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " ")) || "").slice(name.length + 1).split(/\s+/);
  it("no external, inline or evaluated script", () => {
    expect(directive("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"]);
  });
  it("objects, frames, forms and base change forbidden", () => {
    expect(directive("object-src")).toEqual(["'none'"]);
    expect(directive("frame-src")).toEqual(["'none'"]);
    expect(directive("form-action")).toEqual(["'none'"]);
    expect(directive("base-uri")).toEqual(["'none'"]);
  });
  it("no script in the HTML page", () => {
    expect(html.match(/<script[^>]*>/g)).toEqual(['<script type="module" src="app.bundle.js">']);
    expect(html).not.toMatch(/\son[a-z]+="/i);
  });
});

describe("Electron fuses (packaging)", () => {
  it("Node mode, NODE_OPTIONS and inspection disabled; archive verified", () => {
    expect(pkg.build.electronFuses).toMatchObject({
      runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true, enableCookieEncryption: true, grantFileProtocolExtraPrivileges: false,
    });
  });
  it("only application files are packaged (no keys, tests or sources)", () => {
    expect(pkg.build.files).toEqual(["main.js", "main-utils.js", "preload.js", "notify-preload.js", "renderer/**/*", "locales/**/*"]);
  });
});

describe("Windows installer", () => {
  it("uninstall entry named \"pticha\" only (not \"pticha 1.0.x\")", () => {
    expect(pkg.build.nsis.uninstallDisplayName).toBe("${productName}");
    expect(pkg.build.productName).toBe("pticha");
  });
  it("installer file names: lowercase, words separated by \"-\" only (no \"_\")", () => {
    const names = [];
    const walk = (o) => { for (const [k, v] of Object.entries(o)) { if (k === "artifactName") names.push(v); else if (v && typeof v === "object" && !Array.isArray(v)) walk(v); } };
    walk(pkg.build);
    expect(names.length).toBeGreaterThanOrEqual(7);
    for (const n of names) expect(n, n).toMatch(/^pticha-\$\{version\}(-[a-z0-9${}]+)*\.[A-Za-z.]+$/);
    for (const n of names) expect(n, n).not.toContain("_");
  });
});

describe("build pipeline (CI)", () => {
  it("third-party actions pinned to an exact commit", () => {
    const uses = [...workflow.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u, u).toMatch(/@[0-9a-f]{40}$/);
  });
  it("minimal permissions, GitHub token not persisted, tests mandatory before building", () => {
    expect(workflow).toMatch(/^permissions:\n\s+contents: read/m);
    expect(workflow.match(/persist-credentials: false/g).length).toBeGreaterThanOrEqual(2);
    const build = workflow.slice(workflow.indexOf("\n  build:"), workflow.indexOf("\n  release:"));
    expect(build).toMatch(/needs: \[tests, e2e/);
    expect(build).toMatch(/needs\.tests\.result == 'success' && needs\.e2e\.result == 'success'/);   // no build when tests fail
    // the write token is only given to the upload step, after the build
    expect(build.match(/GH_TOKEN/g)).toHaveLength(1);
    expect(build.indexOf("GH_TOKEN")).toBeGreaterThan(build.indexOf("electron-builder"));
  });
});
