# Architecture

A short map of the code. Handle with care: Tor (fail-closed, bridges), the password vault, privacy presets and partition rules. `persist:private` must never come back, and browsing history never goes into Zustand.

## Process layout

```
Electron main (electron/main.cjs)
  ├─ session partitions: persist:main | private-<uuid> | tor-<uuid>
  ├─ electron/ipc/register-*.cjs + channels.cjs
  ├─ electron/adblock/           — engine, lists, page cosmetics, counters
  ├─ electron/privacy/           — cookies, referrer, local network, fingerprint noise, user agent
  ├─ electron/security/          — permissions, screen sharing, popups, certificates, local pages
  ├─ electron/extensions/        — store, manifests, chrome.* bridges
  ├─ electron/passwords/         — vault, generator, autofill
  ├─ electron/tor/               — Tor session, daemon, bridges
  ├─ electron/data/              — bookmarks, history, notes, downloads, session, import
  ├─ electron/windows/           — windows, guests, context menu, picture in picture
  ├─ electron/system/            — updates, default browser, spellcheck, metrics
  ├─ electron/reader/            — reading mode: the article out of the page, its pictures
  ├─ electron/hide/              — elements of pages that the user hid
  ├─ electron/lib/               — small helpers used by several of the above
  └─ BrowserWindow → preload.cjs → React UI (src/)

Renderer (Vite/React)
  ├─ src/App.tsx                 — layout + compose
  ├─ src/hooks/                  — useIpcEvents, useShortcuts, useSessionPersist, useTorSession, …
  ├─ src/store/                  — Zustand slices + persist v8 (history NOT persisted)
  ├─ src/features/tabs/          — TabStrip, TabContent, TabWebview
  ├─ src/features/omnibox/       — BrowserChrome, useOmniboxDraft
  ├─ src/features/dialogs/       — overlays, bookmark handlers
  ├─ src/components/pages/       — side list, page frame and menus shared by Vio's own pages
  ├─ src/components/settings/    — SettingsPage + sections/*
  ├─ src/components/passwords/   — password manager screens
  └─ src/lib/                    — bangs, shortcuts, persistMerge, tabNavigate…
```

## Partitions

| Name              | Persist?      | Use                        |
| ----------------- | ------------- | -------------------------- |
| `persist:main`    | yes           | Normal browsing            |
| `private-<uuid>`  | **never**     | Private window (ephemeral) |
| `tor-<uuid>`      | no            | Tor mode session           |
| `persist:private` | **forbidden** | Legacy — purged at boot    |

Helpers: `electron/lib/partition-names.cjs`, `electron/windows/window-mode.cjs`.

## IPC flow

1. UI calls `window.shell.*` (typed in `src/vite-env.d.ts`).
2. `electron/preload.cjs` → `ipcRenderer.invoke/on` (channel names in `electron/ipc/channels.cjs`).
3. `electron/main.cjs` → `electron/ipc/register-*.cjs` → module APIs.

A new channel is added in three places: `electron/ipc/channels.cjs`, `electron/preload.cjs` and `src/vite-env.d.ts`.

## Where to change what

| Want                                      | Look first                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| Tab / webview behavior                    | `src/features/tabs/TabWebview.tsx`                                                          |
| Tab strip / DnD                           | `src/features/tabs/TabStrip.tsx`                                                            |
| Omnibox chrome                            | `src/features/omnibox/BrowserChrome.tsx`                                                    |
| Omnibox titles / internal URLs            | `src/lib/tabNavigate.ts`                                                                    |
| Bookmarks, history, downloads, extensions | `src/components/{Bookmarks,History,Extensions}Page.tsx`, `DownloadsUI.tsx`                  |
| Settings UI                               | `src/components/settings/sections/*`                                                        |
| Look of Vio's own pages                   | `src/styles/pages.css`                                                                      |
| Settings defaults / migrate               | `DEFAULT_SETTINGS` + `src/lib/persistMerge.ts`                                              |
| Keyboard shortcuts allowlist              | `src/lib/shortcutsRegistry.ts` + `src/hooks/useShortcuts.ts`                                |
| Popup / OAuth policy                      | `electron/security/popup-policy.cjs` → `electron/security/popups.cjs`                       |
| Chrome UA brands                          | `electron/privacy/ua-brands.cjs`                                                            |
| History / notes on disk                   | `electron/data/history.cjs`, `electron/data/notes.cjs` (atomic write)                       |
| Bookmarks export                          | `electron/ipc/register-bookmarks.cjs` (atomic)                                              |
| Guard of pages driven by an extension     | `electron/extensions/page-guard.cjs`, `guarded-sites.cjs`, `tab-debugger.cjs`               |
| When Tor ends                             | `electron/tor/tor-users.cjs`                                                                |
| Forgetting a site after closing           | `electron/data/forget-sites.cjs`, `src/features/forget`                                     |
| A new protection                          | `electron/privacy/privacy.cjs`, the table in `ProtectionTable.tsx`, `test/shields.test.cjs` |
| Panel crash isolation                     | `src/components/ErrorBoundary.tsx`                                                          |
