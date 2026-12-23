<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/logo-horizontal-dark.svg">
    <img src="logo/logo-horizontal.svg" alt="pticha" width="360">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Piquebou/Pticha/actions/workflows/build.yml"><img src="https://github.com/Piquebou/Pticha/actions/workflows/build.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/Piquebou/Pticha/actions/workflows/audit.yml"><img src="https://github.com/Piquebou/Pticha/actions/workflows/audit.yml/badge.svg" alt="dependency audit"></a>
  <a href="https://github.com/Piquebou/Pticha/releases/latest"><img src="https://img.shields.io/github/v/release/Piquebou/Pticha?label=release&color=F5B83D" alt="latest release"></a>
  <a href="https://github.com/Piquebou/Pticha/releases"><img src="https://img.shields.io/github/downloads/Piquebou/Pticha/total?color=2B1E3F" alt="downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Piquebou/Pticha?color=blue" alt="licence MIT"></a>
  <br>
  <img src="https://img.shields.io/badge/platforms-windows%20%7C%20macos%20%7C%20linux-lightgrey" alt="windows | macos | linux">
  <a href="https://matrix.org"><img src="https://img.shields.io/badge/protocol-matrix-000000?logo=matrix" alt="matrix"></a>
  <img src="https://img.shields.io/badge/end--to--end-encrypted-2ea44f" alt="end-to-end encrypted">
  <a href="https://www.electronjs.org"><img src="https://img.shields.io/badge/electron-45-47848F?logo=electron&logoColor=white" alt="electron 45"></a>
</p>

# pticha

**pticha** is a team messaging client for the open [Matrix](https://matrix.org) protocol,
available on **Windows**, **macOS** and **Linux**.

It is designed for everyday professional use: team rooms, direct messages, threads, file sharing,
end-to-end encryption and single sign-on (SSO / OIDC) with the company directory (Keycloak, Authentik,
Microsoft Entra ID…). It works with any compatible Matrix server (Synapse, Conduit, Dendrite…).

The interface is available in **English**, **French**, **Spanish**, **German**, **Italian** and **Portuguese**.

**Website: [piquebou.github.io/Pticha](https://piquebou.github.io/Pticha/)** — downloads, getting started, deployment in a company.

<p align="center"><img src="docs/screenshots/demo.gif" width="760" alt="pticha: sending a message, adding a reaction and replying in a thread"></p>

| | |
|---|---|
| ![A room with an image, reactions, a code block and a mention](docs/screenshots/conversation-light.png) | ![Thread panel next to the conversation](docs/screenshots/thread-light.png) |
| ![Dark theme](docs/screenshots/conversation-dark.png) | ![Search across every room](docs/screenshots/search-dark.png) |

The screenshots are made in the real application with fictional data (`node scripts/screenshots.mjs`, see the script).

---

## Features

### Conversations
- **Spaces**: bar of spaces on the left of the list; a space shows its rooms and those of its sub-spaces, with an
  unread badge per space; browse a space to join its rooms; order chosen by dragging (`Ctrl+Alt+↑/↓` to change space);
  create a space, add existing rooms, invite; a room created while a space is selected goes into it; the spaces bar can be hidden
  (Display menu)
- Public and private rooms, direct messages (one-to-one or group), invitations, room and user directory
- **Rooms that people ask to join**: request with a message from the directory or a space; moderators see the
  requests in the room and accept or decline them. Room settings: who can join, publication in the directory, main
  address, who can write (announcement rooms), who can invite, who can notify the whole room
- Navigation bar with quick search (`Ctrl+K` / `⌘+K`), back / forward history
- Conversation list in extended (last message preview), medium or condensed view; sorted by activity or
  by name; grouped by unread, favourites or conversation type
- Unread badges (mentions in red, threads in blue), "mark as read / unread", favourites,
  per-room notifications (all messages / mentions / off), presence status

### Several accounts, one list
- Sign in to **several Matrix accounts** at the same time, on the same server or on different servers
  (*Add an account* in the avatar menu), without switching views: every conversation is merged into the
  list on the left
- A **colour stripe** shows the account of each conversation; a room joined by several accounts appears only
  once (multi-colour stripe) and the identity used is chosen below the composer
- **"All / account" filters** at the top of the list, with the **unread count per account** (red with "@"
  when there is a mention)
- Customisable name and colour for each account; shared presence status; sign-out account by account
- Each account keeps its own local data (sync, encryption keys), all encrypted

### Messages
- Formatting: `*bold*`, `_italic_`, `~strikethrough~`, `` `code` ``, ```` ```language ```` code blocks with
  **syntax highlighting** and a "Copy" button, quotes, lists, links; formatting toolbar
- **Every emoji** (1,870: flags, keycaps…) by category, searched in the interface language; text emoticons
  turned into emojis when sending (`:)` → 🙂, `;)` → 😉, `:D` → 😀, can be turned off)
- `@name` mentions (and `@all` / `@here`), `#room` links, emojis with a list as soon as `:` is typed,
  commands `/me` `/shrug` `/join` `/leave` `/topic` `/invite` `/kick` `/msg` `/nick` `/status`
- **Threads**, quotes (replies), reactions, editing (`↑`), deletion, forwarding, pinning
- **Read receipts** (✓ sent, ✓✓ read), "Read by", "Unread messages" separator
- **Voice messages** (microphone button): listen before sending, player with waveform and speed; same format as
  Element
- Images (original proportions and transparency kept), videos, audio, files; drag and drop and paste;
  **animated GIFs** and **shared GIF packs** hosted on your Matrix server (no third-party service; a whole folder of
  images can be imported into a pack);
  link previews (unencrypted rooms)
- **Messages too long for Matrix** (over 64 KB): pticha offers to send them as a text file (`.txt`) instead, in the same
  thread and as a reply to the same message; text files are read in pticha with **Read** (plain text, nothing interpreted)
- "… is typing" indicator, desktop and sound notifications; "Busy" status: only direct messages and
  direct mentions notify

### Productivity
- **Message search** (Ctrl+F: this room; Ctrl+Shift+F: every room of every account): accent- and
  case-insensitive, quoted terms; encrypted rooms are searched on the device only (nothing is sent to the server)
- **Keyboard shortcuts**: Ctrl+K (go to), Alt+↑/↓ (previous / next room), Alt+Shift+↑/↓ (unread), Esc (mark
  as read), Shift+Esc (mark everything as read), Ctrl+/ or F1 (full list)
- **Drafts** visible in the list (pencil, "Draft: …" preview), encrypted on disk
- **Scheduled messages** (clock button next to Send) and **reminders** ("Remind me" on a message)
- **Saved messages** ("Save for later" on a message): list in the avatar menu, kept in the Matrix profile
- **Export a conversation** (room menu): readable page (HTML, no script) or data (JSON), loaded messages or the
  whole history; a warning reminds that an encrypted room is exported in clear text
- **Custom status** with a time limit (30 min … this week) and **scheduled do not disturb** (evenings, weekends)
- **Custom sections** in the list ("Projects", "Customers"…), order chosen by hand, saved in the profile
- **Polls** (standard Matrix format, compatible with Element): single or multiple choice, results live or on closing
- **Welcome guide** on first sign-in (landmarks, essentials, recovery key, notifications)

### Accessibility and languages
- **Interface in English, French, Spanish, German, Italian or Portuguese** (automatic from the system language, or chosen in Preferences)
- Interface size (80 to 150 %, Ctrl+= / Ctrl+- / Ctrl+0), message density, **high contrast**, reduced
  motion; works with screen readers (NVDA, VoiceOver) and entirely with the keyboard;
  automatic WCAG 2.1 AA audit (axe-core) on every commit

### Application
- **Notification area** (Windows, Linux): closing the window puts it next to the clock, pticha stays connected
  (red dot when there are unread messages); click the icon to reopen it, right-click → *Quit*. Can be turned off
  in *Preferences*; **start with the computer** (option, minimised to the notification area)
- **Instant start-up**: the conversation list shows at once (encrypted index of the last rendering),
  then updates in one go once the accounts are reconnected
- **Version number** visible at the bottom of the conversation list and in *About*
- **New version notice** at the bottom of the conversation list, with a link to the release page (nothing is
  downloaded or installed by itself; can be turned off in *Preferences*)

### Appearance
- **Light** (default), **dark** or **automatic** theme (follows the system setting)
- Background colours customisable per area (navigation bar, conversation list, conversation area,
  right panel) and accent colour; text adapts automatically to stay readable
- Settings saved in the user's **Matrix profile**: they follow the user across devices

### Security
- Matrix end-to-end encryption (rooms, direct messages, attachments)
- Recovery key: encryption setup and restoration of the encrypted history
- **Emoji verification** between your devices or with another user; device list
- **Encrypted local data**: session tokens, media cache (AES-256-GCM) and encryption key database,
  protected by an operating-system key (DPAPI on Windows, Keychain on macOS, GNOME / KDE secret service on Linux)
- Hardened application (sandbox, Electron fuses, minimal permissions, filtered content):
  see [SECURITY.md](SECURITY.md), which also explains how to report a vulnerability

### Administration (server administrators)
"Administration" in the account menu, shown to server administrators only:
- **Server**: Synapse (and Matrix Authentication Service) version, accounts, rooms, background tasks
- **Users**: search, badges, details (devices, rooms, media, sessions, e-mail addresses, identity provider
  links), create, CSV import, password reset, admin rights, lock, suspend, shadow-ban, deactivate / erase,
  reactivate, delete all messages, rate limit, experimental features, account data (read only)
- **Rooms**: search, details, members, history viewer (jump to a date), space content, add a user, room
  admin, block, purge history, delete; media quarantine
- **Reports**, **media** (quarantine, protection, deletion), **statistics** (media per user, room sizes),
  **federation** (unreachable servers, retry), **registration tokens**

With Matrix Authentication Service, admin mode asks the identity provider for a separate token with the
`urn:synapse:admin:*` and `urn:mas:admin` scopes, kept in memory only and revoked when leaving admin mode;
accounts are then managed through MAS. Every destructive action is confirmed.

### Debug mode
Preferences → "Debug mode" adds a live log of recent events (sync, decryption failures, warnings and errors)
to the account menu, kept in memory only, with tokens and passwords masked; it can be copied or saved.

### Sign-in
pticha automatically detects what the server offers:
- **Native Matrix OIDC** (delegated authentication, e.g. Matrix Authentication Service + Keycloak):
  dynamic client registration, PKCE, automatically refreshed tokens, revocation on sign-out
- **SSO** through the Matrix server and an identity provider (OIDC, SAML, CAS)
- User name and password

The identity provider's sign-in page opens in the system browser, then pticha takes over again
automatically (return on a local address, RFC 8252).

---

## Installation

Installers are published in the [Releases](../../releases); what changed in each version is in the
[change log](CHANGELOG.md) (pticha also shows the notable changes once after an update):

| System | File |
|---|---|
| Windows | `pticha-<version>-setup.exe` (installer), `pticha-<version>-portable.exe` (no installation) |
| macOS | `pticha-<version>-arm64.dmg` (Apple Silicon), `pticha-<version>-x64.dmg` (Intel) |
| Linux (Debian, Ubuntu…) | `pticha-<version>-amd64.deb` |
| Linux (Fedora, RHEL, openSUSE…) | `pticha-<version>-x86_64.rpm` |
| Linux (any distribution) | `pticha-<version>-x86_64.AppImage` |

**Windows deployment (silent installation)**: options of `pticha-<version>-setup.exe`:

| Option | Effect |
|---|---|
| `/S`, `/silent`, `/SILENT`, `/verysilent` | installation without any window |
| `/allusers` | installation for every user of the machine (administrator rights) |
| `/currentuser` | installation for the current user (default) |
| `/D=C:\Path\pticha` | installation folder (always last) |

```bat
:: for every user (C:\Program Files\pticha), from an administrator command prompt
pticha-<version>-setup.exe /silent /allusers
"%ProgramFiles%\pticha\Uninstall pticha.exe" /silent

:: for the current user only (%LOCALAPPDATA%\Programs\pticha), the default behaviour of /silent
pticha-<version>-setup.exe /silent
"%LOCALAPPDATA%\Programs\pticha\Uninstall pticha.exe" /silent
```

**Turning off the new version notice for the whole fleet** (when the deployment tool installs the updates): Windows
registry value `HKLM\SOFTWARE\Policies\pticha`, `UpdateCheck` (DWORD) = `0`
(`reg add "HKLM\SOFTWARE\Policies\pticha" /v UpdateCheck /t REG_DWORD /d 0 /f`); macOS and Linux:
`{"updateCheck": false}` in `/Library/Application Support/pticha/policies.json` or `/etc/pticha/policies.json`; any system:
environment variable `pticha_update_check=0`. GitHub is then never contacted and the option is greyed out.

The files are not signed with a publisher certificate:
- **Windows**: SmartScreen may show a warning → *More info* → *Run anyway*.
- **macOS**: on first launch, right-click the application → *Open*. If macOS says the application is
  damaged: `xattr -cr /Applications/pticha.app`.

---

## Server configuration for single sign-on (Keycloak example)

### Native OIDC: Synapse + Matrix Authentication Service (MAS) + Keycloak

Keycloak is declared as the MAS upstream provider; Matrix clients talk to the MAS.
MAS configuration excerpt (to adapt, see the MAS documentation):

```yaml
upstream_oauth2:
  providers:
    - id: 01JSHPZHAXC50QBKH67MH33TNF        # fixed ULID
      human_name: Keycloak
      issuer: https://sso.example.com/realms/company
      client_id: matrix-auth
      client_secret: "<Keycloak client secret>"
      token_endpoint_auth_method: client_secret_basic
      scope: "openid profile email"
      claims_imports:
        localpart:   { action: require, template: "{{ user.preferred_username }}" }
        displayname: { action: suggest, template: "{{ user.name }}" }
```

pticha registers itself with the MAS as a native client (return address
`http://127.0.0.1/pticha-oauth`, port chosen on each sign-in). No client-side setting is needed.

### SSO: Synapse `oidc_providers` + Keycloak

```yaml
public_baseurl: https://matrix.example.com/

oidc_providers:
  - idp_id: keycloak
    idp_name: "Company account"
    issuer: "https://sso.example.com/realms/company"
    client_id: synapse
    client_secret: "<secret>"
    scopes: ["openid", "profile", "email"]
    user_mapping_provider:
      config:
        localpart_template: "{{ user.preferred_username }}"
        display_name_template: "{{ user.name }}"

# Skips the "Continue to your account" confirmation page for pticha
sso:
  client_whitelist: ["http://127.0.0.1:"]
```

Redirect URL to allow in Keycloak: `https://matrix.example.com/_synapse/client/oidc/callback`.

### pticha settings

Before building, `src/config.js` lets you define a server offered by default, the address presented to the
authorization server when the client registers, or a fixed client ID when dynamic registration is disabled.

### Company GIF library

pticha uses no external GIF service: GIFs are **Matrix image packs** (MSC2545 format, also understood by
FluffyChat, Cinny or Nheko), stored on your server. There are three levels:

- **Company library**: create a dedicated public room (e.g. `#gifs:example.com`), read-only for users;
  its managers add GIFs through the GIF button → *GIFs of this room*. Declare its address in `gifPackRooms`
  (`src/config.js`): pticha joins it automatically, hides it from the conversation list and offers its GIFs
  to everyone.
- **Room pack**: any room can have its own GIFs (for its members); anyone can enable it to use it in all
  their conversations.
- **My GIFs**: personal pack, synced across your devices; *Add to my GIFs* from the menu of any received image.

GIFs are sent as stickers (`m.sticker`). The files of a pack are uploaded to the server without end-to-end
encryption, since they are meant to be shared.

---

## Development

Requirements: Node.js 20 or later.

```bash
npm install
npm start               # builds the interface and starts the application
npm run dist:win        # Windows
npm run dist:linux      # Linux
npm run dist:mac        # macOS (on a Mac)
```

| Path | Role |
|---|---|
| `main.js`, `preload.js` | Electron main process: window, internal `app://` protocol, local authentication return, keys protected by the system |
| `src/app.js` | Application interface and logic |
| `src/i18n.js`, `locales/` | Interface language: English source texts, French and Spanish translations |
| `src/markdown.js` | Message formatting |
| `src/media.js`, `src/diskcache.js` | Matrix media (authenticated, encrypted) and encrypted disk cache |
| `src/icons.js`, `src/util.js`, `src/sas.js`, `src/emojis.js` | Icons, interface helpers, verification emojis, emojis |
| `src/theme.js` | Light / dark themes and custom colours |
| `src/config.js` | Settings that can be changed before building |
| `scripts/build.mjs` | Build (esbuild) and generation of third-party licences |
| `scripts/audit-osv.mjs` | Supply-chain audit (OSV database) |
| `main-utils.js`, `src/accounts.js`, `src/logic.js` | Security checks, accounts and encrypted sessions, business rules (unit-tested) |
| `tests/`, `vitest.config.mjs` | Unit tests and coverage thresholds |
| `renderer/` | HTML, CSS, icon |
| `.github/workflows/build.yml` | Automatic Windows / macOS / Linux builds and release publishing |

### Translations

English is the source language: interface texts are written in English in the code (`T("…")`) and
translated in `locales/fr.json` and `locales/es.json` (main-process texts: `locales/main.json`).
Plurals are stored as `{ "one": …, "other": … }`. Tests check that every text is translated in every
language, that placeholders (`{0}`…) are kept, and that no French text appears outside `locales/`.

### Tests (mandatory on every commit)

| Area | Content | Command |
|---|---|---|
| **Functional** | application modules (formatting, accounts, encrypted sessions, encrypted cache, media, themes, translations, interface) and end-to-end scenarios (sign-in, messages, code, mentions, threads, reactions, theme, multiple accounts, languages) | `npm test` · `npm run test:e2e` |
| **Security** | malicious HTML filtering, Electron configuration (sandbox, CSP, fuses, internal messages, exposed API), main-process checks, local encryption, repository compliance; booby-trapped message end to end | included |
| **Regression** | one test per fixed bug (unit or end to end) | included |

- `npm install` installs a **Git `pre-commit` hook** (`.githooks/`): it refuses keys, certificates and secrets,
  runs the dependency audit, then every unit test with the coverage thresholds (90 % of lines and functions,
  80 % of branches) and, when a test server is configured, the end-to-end tests.
- End-to-end tests locally: `npm run e2e:server` starts a disposable Synapse (Docker) and prints the two
  variables to export (`PTICHA_E2E_HS`, `PTICHA_E2E_SECRET`); then `npm run test:e2e`, or `npm run test:all`.
  With `PTICHA_E2E_REQUIRED=1`, the hook refuses the commit when these tests cannot run.
- **CI**: on every push and pull request, the "Unit tests and coverage" and "End-to-end tests" jobs
  (disposable Synapse + real application) are mandatory; no build or release without them.

### Publishing a version

```bash
git tag v1.0.0
git push origin v1.0.0
```

The GitHub Actions build produces the `.exe`, `.dmg`, `.deb`, `.rpm` and `.AppImage` installers and attaches
them to a Release, with a `SHA256SUMS.txt` checksum file.

CI is set up for the GitHub free plan:

| Event | What runs |
|---|---|
| push to `main`, pull request | dependency audit, tests, end-to-end tests (Linux) |
| `vX.Y.Z` tag | same + Windows / macOS / Linux builds, installers uploaded straight to the Release |
| manual run (*Actions → Build → Run workflow*) | same + builds for the 3 systems, as a check (nothing is kept) |
| every day | dependency audit |

No artifact is stored (500 MB quota), documentation-only changes trigger nothing, and a new push cancels the
running workflow on the same branch.

macOS is built on an Apple Silicon runner (`macos-15`), which produces both the Apple Silicon and Intel files
(GitHub's Intel runners were no longer acquired).

---

## Licence

pticha is distributed under the **MIT licence** (see [LICENSE](LICENSE)).

It relies on open-source software distributed under their own licences (MIT, Apache-2.0, BSD,
MPL-2.0): matrix-js-sdk and matrix-sdk-crypto-wasm (The Matrix.org Foundation), Electron, DOMPurify,
highlight.js, icon paths derived from Feather Icons, and the Twemoji emoji artwork (CC-BY 4.0, by Twitter, Inc and
other contributors) in a COLR font (twemoji-colr-font, OFL-1.1). The full text of these licences is generated at
build time (`renderer/THIRD_PARTY_LICENSES.txt`) and can be read in the application
(*Preferences → About*).

"Matrix" is a trademark of The Matrix.org Foundation. pticha is an independent project, not affiliated
with The Matrix.org Foundation.
