# Changelog

Every version of pticha, newest first. The installers of each version are on the
[releases page](https://github.com/Piquebou/Pticha/releases).
After an update, pticha shows the notable changes once (account menu → *What's new* to see them again).

## Unreleased

### Fixed
- The new version notice only appears once the version has an installer for your system (macOS files can come later)
- Releases are published as soon as the Windows and Linux installers are built, without waiting for GitHub's macOS
  machines; the macOS files are added when they are built

## 1.2.4 — 2026-12-23

### Added
- Messages too long for Matrix (over 64 KB, a little less in an encrypted room) are offered as a text file (`.txt`),
  in the same thread and as a reply to the same message; declining puts the text back in the field
- Hint while typing a message that is too long; edits and scheduled messages that are too long are refused with an explanation
- Text attachments can be read in pticha (**Read** button, plain text, up to 2 MB)
- *What's new* after an update, also in the account menu; this change log

### Fixed
- Attachments are always uploaded and sent with the account of the room

## 1.2.3 — 2026-12-23

### Added
- Administrator policy: the new version notice can be turned off for every user (Windows registry, policy file on
  macOS and Linux, environment variable); GitHub is then never contacted
- `:rocket:` short name for the rocket emoji

### Fixed
- `@room:example.org` (a user ID) and `@all-hands` no longer notify the whole room
- Power levels written as text (old room versions) are read for the @room rights
- A message without a valid date no longer stops a conversation export

### Security
- No page of the application can open a window, embed a page, navigate or be redirected outside the interface
- On Windows, the policy is read with the system's `reg.exe` by its full path
- The local sign-in return page has a strict content security policy

## 1.2.2 — 2026-12-22

### Added
- Every emoji (1,870, flags and keycaps included), by category, searched in the interface language
- Text emoticons (`:)`, `;)`, `:D`, `<3`…) turned into emojis (can be turned off in Preferences)
- A whole folder of images can be imported into a GIF pack

### Fixed
- `:` autocompletion puts the emojis whose short name starts with the typed text first
- Enter after an emoticon sends the message instead of picking a suggestion

## 1.2.1 — 2026-12-22

### Added
- The spaces bar can be hidden (Display menu, Preferences, right-click)
- "Why?" link and room menu entry explaining who can notify the whole room

### Fixed
- @room rights computed as the specification says (room creators of recent room versions, rooms without power levels)

## 1.2.0 — 2026-12-21

### Added
- Spaces: bar on the left, unread badges, browse and join, order by dragging, create a space, add and remove rooms, invite
- Voice messages (listen before sending, player with waveform and speed, Element format)
- Saved messages ("Read later")
- Requests to join a room (knock) and room access settings
- Export of a conversation (readable HTML page or JSON)
- Interface in German, Italian and Portuguese
- New version notice (link to the release page, nothing downloaded by itself)

### Fixed
- Going to a message found by the search, which is highlighted
- Mentions with several accounts
- Joining a recent room version by its ID
- Room notifications menu

## 1.1.4 — 2026-12-20

### Added
- Website and screenshots

### Security
- Fixes from a security and code audit

## 1.1.3 — 2026-12-19

### Added
- New logo

### Fixed
- The welcome guide closes the security dialog once done
- The Windows installer keeps the taskbar pin

## 1.1.2 — 2026-12-18

### Added
- Colour emojis on every system (bundled font)

## 1.1.1 — 2026-12-18

### Fixed
- Very wide spaces on Linux

## 1.1.0 — 2026-12-17

### Added
- Reply from notifications (natively on macOS, quick-reply window on Windows and Linux)
- Administration panel: users, rooms, reports, media, statistics, federation, registration tokens,
  Matrix Authentication Service and advanced tools
- Debug mode and debug log

## 1.0.5 — 2026-12-17

### Added
- Rooms with unread messages but no notification are shown; notification level per account
- Warning when an account's notifications are turned off on the server

## 1.0.4 — 2026-12-17

### Added
- Colours per account, account filter overflow, read receipt avatars, ↑/↓ through my own messages

## 1.0.3 — 2026-12-16

### Added
- Sign-in with user name and password on native OIDC servers that accept it
- @room shown as a pill and highlighted according to the room setting

## 1.0.2 — 2026-12-10

### Added
- Whole-room mentions: room setting, default for new rooms, warning

## 1.0.1 — 2026-12-10

### Fixed
- Editing a message twice; mentions lost on edit; sending an empty edit deletes the message

## 1.0.0 — 2026-12-09

First version: Matrix team messaging client for Windows, macOS and Linux, with rooms, direct messages, threads,
replies, mentions, reactions, end-to-end encryption, search, attachments, polls, scheduled messages and reminders,
sections, several accounts, notifications, accessibility (WCAG 2.1 AA), English, French and Spanish.
