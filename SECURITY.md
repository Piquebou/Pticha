# Security

## Reporting a vulnerability

Please **do not** open a public issue for a security vulnerability.
Use GitHub private reporting: **Security → Report a vulnerability** tab of this repository.
Include the pticha version, the operating system and, if possible, the steps to reproduce.

## Measures in place

- **Electron**: context isolation, sandbox, no Node.js integration in the interface, no `webview`;
  navigation and redirects limited to the internal `app://local` protocol, for every page of the application
  (new windows and embedded pages refused everywhere); external links opened in the system browser
- **Electron fuses**: no "Node" mode (`ELECTRON_RUN_AS_NODE`), no `NODE_OPTIONS` or inspection options,
  application loaded only from the archive whose integrity is verified
- **Permissions**: only notifications, clipboard writing and video full screen are granted (camera, screen,
  geolocation… refused); the microphone only for a voice message the user has just started to record: the main
  process allows one sound-only request from the main window, within 10 seconds, then refuses again
- **Internal messages**: the main process only accepts requests coming from the pticha window,
  with validated parameters
- **Message content**: filtered HTML (DOMPurify), no remote image loaded, CSS classes limited to
  syntax highlighting, strict content security policy (CSP)
- **Authentication**: return on a local address (RFC 8252); OIDC with PKCE and a `state` parameter;
  SSO with a random return path on every sign-in; the local return page has a strict CSP (no script, no frame);
  warning for a server without HTTPS
- **Encrypted local data** (key protected by DPAPI / macOS Keychain / Linux secret service):
  session tokens, media cache, Matrix encryption key database, conversation list index
  (names and previews, shown at start-up), drafts, scheduled messages and reminders; without system protection,
  this data stays in memory and is never written in clear
- **New version notice**: pticha reads the number of the latest release from the GitHub API (no account, no
  personal data); the notice only opens the release page in the browser, nothing is downloaded or run by itself.
  Can be turned off in *Preferences*, or for every user by the administrator (registry, policy file or environment
  variable: see the README), GitHub then never being contacted; on Windows the registry is read with the system's
  `reg.exe` by its full path (never a program of the same name in the current folder)
- **Search**: encrypted rooms are searched on the device only, in memory (nothing is sent to the server or written to disk)
- Matrix **end-to-end encryption**; warning before forwarding an encrypted message to an unencrypted room
- **Build**: locked dependencies (`package-lock.json`), GitHub Actions pinned to an exact commit
- **Mandatory supply-chain audit** (OSV database), on every commit (hook), on every push before any
  installation (CI) and every day: npm packages *and* GitHub Actions. **Every known vulnerability blocks, whatever
  its severity**, as does a malicious package or an unpinned action; the rule is to fix (update, or a fixed
  version forced through `overrides` in `package.json` when a dependency is slow to do so). A temporary exception
  (`.osv-exceptions.json`, justified and dated) remains a last resort; never for a malicious package
- **Mandatory security tests** (`pre-commit` hook and CI): malicious HTML filtering, Electron configuration
  and CSP checked in the code, main-process checks, local encryption, no secrets in the repository,
  and a booby-trapped message sent end to end in the real application

## Known limitations

- On Linux without a secret service (GNOME Keyring, KWallet), the local key cannot be protected:
  pticha then writes no media to disk, but session tokens stay stored without encryption.
- The sync cache (room list, message text of unencrypted rooms) is not encrypted.
- The executables are not signed with a publisher certificate.
