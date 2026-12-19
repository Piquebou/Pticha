// Download buttons: latest release (GitHub API), installer chosen from the visitor's system.
// No cookie, no tracker; without the API (blocked, offline), the links lead to the releases page.
(async () => {
  const main = document.getElementById("dl-main");
  const others = document.getElementById("dl-others");
  const version = document.getElementById("dl-version");
  if (!main) return;
  const ua = navigator.userAgent;
  const os = /Windows/i.test(ua) ? "windows" : /Mac OS X|Macintosh/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) && !/Android/i.test(ua) ? "linux" : "";
  let release;
  try {
    const r = await fetch("https://api.github.com/repos/Piquebou/Pticha/releases/latest", { headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) return;
    release = await r.json();
  } catch { return; }
  const files = Object.fromEntries((release.assets || []).map((a) => [a.name, a.browser_download_url]));
  const v = String(release.tag_name || "").replace(/^v/, "");
  const f = (suffix) => files[`pticha-${v}${suffix}`];
  const choices = {
    windows: [["Download for Windows", f("-setup.exe"), "installer"]],
    mac: [["Download for Mac", f("-arm64.dmg"), "Apple Silicon"], ["Download for Mac", f("-x64.dmg"), "Intel"]],
    linux: [["Download for Linux", f("-x86_64.AppImage"), "AppImage"], ["Debian / Ubuntu", f("-amd64.deb"), ".deb"], ["Fedora / openSUSE", f("-x86_64.rpm"), ".rpm"]],
  }[os];
  const button = (cls, [label, href, detail]) => {
    const a = document.createElement("a");
    a.className = "btn " + cls;
    a.href = href;
    a.append(label + " ");
    const s = document.createElement("small");
    s.textContent = detail;
    a.append(s);
    return a;
  };
  if (choices?.every(([, href]) => href)) {
    main.replaceWith(...choices.map((c, i) => button(i ? "secondary" : "primary", c)));
    if (others) others.hidden = false;
  }
  if (version && v) version.textContent = "Version " + v + " — ";
})();
