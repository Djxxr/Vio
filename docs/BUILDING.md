# Building Vio

You need Node.js 22 or newer and Git. The code itself is described in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

```bash
npm ci
npm run electron:dev
```

This starts Vite on `127.0.0.1:5173` and Electron with `VITE_DEV_SERVER`.

```bash
npm run typecheck
npm run lint
npm test
```

## Installers

```bash
npm run electron:build         # Windows, in release/
npm run electron:build:linux   # AppImage and rpm, in release-linux/
```

## Custom installers (Windows)

Both share the same look and screens (code in `build/installer/app/`). They are compiled with `csc.exe` from the .NET Framework that ships with Windows, so no SDK is needed. They follow the system language too (Polish or English).

```bash
# Full installer with everything inside (~120 MB) → release/Vio-Installer-<version>.exe
npm run electron:build:custom

# Web installer (a few MB) → release/Vio-Setup-Web.exe
npm run electron:build:web
```

The web installer downloads the newest release from GitHub Releases (the repo is set in `WEB_REPO` in `scripts/build-custom-installer.cjs`). It only installs when the file matches the checksum from the release: `latest.yml` (SHA-512) or a file with `sha256` in its name. The release must contain `Vio-Setup-<version>.exe` and one of those files. Silent mode: `/S`, optionally `/D=path` at the end.

## Custom installers (Linux)

Same look and screens, built with Electron (`build/installer/linux/app/`). They install the Vio AppImage for the current user, without root: the file goes to `~/.local/share/vio`, plus an icon, an app menu entry (with an "Uninstall Vio" action) and an optional desktop shortcut. Building works only on Linux or in WSL.

```bash
# Full installer with the Vio AppImage inside → release-linux/Vio-Setup-Linux-<version>.AppImage
npm run electron:build:linux:installer

# Web installer → release-linux/Vio-Setup-Web-Linux.AppImage
npm run electron:build:linux:web
```

The web version checks the file against `latest-linux.yml` (SHA-512) or a file with `sha256` in its name. The release must contain `Vio-<version>.AppImage`. Command line: `--silent` (never starts Vio), `--dir=path`, `--uninstall`.

## Releases

Before a release run the `packaged` workflow (Actions → packaged → Run workflow). It installs the last released version on Windows and Linux, fills a profile, upgrades and checks that nothing got lost.

After updating `@ghostery/adblocker`, rebuild `resources/adblock-engine.bin`: start Vio with a fresh profile, update the lists in Settings → Adblock, close it and copy `adblock-lists/engine.bin` and `engine.rules.json` from the profile. `test/adblock-engine.test.cjs` fails until that is done.

Push a tag `vX.Y.Z` that matches the version in `package.json`. GitHub Actions builds the Windows and Linux files, takes the notes from `CHANGELOG.md` and publishes the release. Installed copies find it through `latest.yml` and `latest-linux.yml`.

## Translations

UI strings live in `src/i18n/locales/en.json` and `pl.json` (the main process reads the same files through `electron/lib/locale.cjs`). Every key must exist in both files.

## Notes

- Normal session: `persist:main`. Private and Tor windows use separate in-memory partitions (never `persist:private`).
- Browsing history is not kept in Zustand (only on disk, through the main process).
