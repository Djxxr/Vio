# Vio

A private desktop web browser built with Electron + Vite + React (Windows first, Linux builds too).

The interface follows the system language: Polish on a Polish system, English everywhere else. It can be changed in Settings → General → Interface language.

## Requirements

- **Windows** 10/11 (x64)
- **Node.js** 20 LTS or newer (npm included)
- Git (for collaboration and the "Pull changes" button in dev mode)

## Development

```bash
npm ci
npm run electron:dev
```

Starts Vite on `127.0.0.1:5173` and Electron with `VITE_DEV_SERVER`.

Tests and type checks only:

```bash
npm run typecheck
npm test
```

## Build the .exe (NSIS)

```bash
npm run electron:build
```

The installer goes to `release/`.

### Custom installers (Windows)

Both share the same look and screens (code in `build/installer/app/`). They are compiled with `csc.exe` from the .NET Framework that ships with Windows, so no SDK is needed. They follow the system language too (Polish or English).

```bash
# Full installer with everything inside (~120 MB) → release/Vio-Installer-<version>.exe
npm run electron:build:custom

# Web installer (a few MB) → release/Vio-Setup-Web.exe
npm run electron:build:web
```

The web installer downloads the newest release from GitHub Releases (the repo is set in `WEB_REPO` in `scripts/build-custom-installer.cjs`). It only installs when the file matches the checksum from the release: `latest.yml` (SHA-512) or a file with `sha256` in its name. The release must contain `Vio-Setup-<version>.exe` and one of those files. Silent mode: `/S`, optionally `/D=path` at the end.

### Custom installers (Linux)

Same look and screens, built with Electron (`build/installer/linux/app/`). They install the Vio AppImage for the current user, without root: the file goes to `~/.local/share/vio`, plus an icon, an app menu entry (with an "Uninstall Vio" action) and an optional desktop shortcut. Building works only on Linux or in WSL.

```bash
# Full installer with the Vio AppImage inside → release-linux/Vio-Setup-Linux-<version>.AppImage
npm run electron:build:linux:installer

# Web installer → release-linux/Vio-Setup-Web-Linux.AppImage
npm run electron:build:linux:web
```

The web version checks the file against `latest-linux.yml` (SHA-512) or a file with `sha256` in its name. The release must contain `Vio-<version>.AppImage`. Command line: `--silent` (never starts Vio), `--dir=path`, `--uninstall`.

Release with `latest.yml` (auto-updates):

```bash
npm run release
```

## Translations

UI strings live in `src/i18n/locales/en.json` and `pl.json` (the main process reads the same files through `electron/lib/locale.cjs`). Every key must exist in both files.

## Notes

- Normal session: `persist:main`. Private and Tor windows use separate in-memory partitions (never `persist:private`).
- Browsing history is not kept in Zustand (only on disk, through the main process).
