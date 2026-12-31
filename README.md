<p align="center">
  <img src="assets/logo.svg" width="140" alt="Vio logo">
</p>
<h1 align="center">Vio</h1>
<p align="center">
  A calm, private web browser with ad blocking, a password vault and Tor windows built in.<br>
  Windows and Linux. English and Polish.
</p>
<p align="center">
  <a href="https://github.com/Djxxr/Vio/releases/latest"><b>Download for Windows</b></a>
  &nbsp;|&nbsp;
  <a href="https://github.com/Djxxr/Vio/releases/latest"><b>Download for Linux</b></a>
  &nbsp;|&nbsp;
  <a href="CHANGELOG.md">What's new</a>
</p>
<p align="center">
  <a href="https://github.com/Djxxr/Vio/actions/workflows/tests.yml"><img src="https://github.com/Djxxr/Vio/actions/workflows/tests.yml/badge.svg" alt="Tests"></a>
</p>

<img src="docs/screenshots/demo.gif" alt="Vio in use: opening a page, moving a bookmark, changing the protection level and the theme">

Vio blocks ads and trackers from the first start. Bookmarks, history, downloads, passwords and settings share one layout, so everything is where you expect it.

No account. Your bookmarks, history and passwords stay on your computer.

## What it does

**Shows what protection changes.** Three levels side by side in one table: what gets blocked, what is only limited and what may break a site. Pick one, or set every row yourself.

<img src="docs/screenshots/privacy.png" alt="Privacy: Standard, Strict and Custom levels compared in one table">

**Keeps your passwords.** An encrypted vault with 2FA codes, import from a CSV file and a check for weak, reused and leaked passwords.

<img src="docs/screenshots/passwords.png" alt="Passwords: saved accounts in the vault">

**Finds what you saw.** History with a calendar: the stronger the colour, the more you visited that day. Click a day to jump there.

<img src="docs/screenshots/history.png" alt="History grouped by hour, with a calendar and the most visited sites">

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/bookmarks.png" alt="Bookmarks grouped by folder"></td>
    <td width="50%"><img src="docs/screenshots/look.png" alt="Appearance settings with a live preview"></td>
  </tr>
  <tr>
    <td><b>Keeps bookmarks tidy.</b> All folders on one page. Drag a bookmark to another folder, or bring them over from your old browser with their folders, names and icons.</td>
    <td><b>Looks the way you like.</b> Eight themes with a live preview, and a home page you arrange yourself, with notes, a calendar, tasks and weather.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/generator.png" alt="Password generator"></td>
    <td><img src="docs/screenshots/downloads.png" alt="Downloads with progress"></td>
  </tr>
  <tr>
    <td><b>Makes strong passwords.</b> Random characters or words that are easier to type, with an estimate of how strong they are.</td>
    <td><b>Handles downloads.</b> Pause, resume, open the folder. Files that could be dangerous are marked.</td>
  </tr>
</table>

Also inside:

- **Ad blocking:** filter lists that update daily, YouTube support and exceptions for single sites
- **Private windows:** cookies, cache and history live only in memory and disappear with the window
- **Tor windows:** a separate session through the Tor network, with bridges
- **Guard:** when an extension drives a page for you, Vio shows it, stops it with one click and asks before a bank, a payment or a sign-in page
- **Reading mode:** an article without the rest of the page, also read aloud by your computer
- **Hide an element** of a page for good, and **forget a site** when you close its last tab
- **Import:** bookmarks, history and extensions from Chrome, Edge, Brave, Opera, Vivaldi, Firefox and more
- **Chrome extensions:** install them from the Chrome Web Store, choose the sites each one works on, use their side panels and shortcuts
- **Tabs:** at the top or on the side, groups, a switcher with thumbnails, sleeping and archiving of tabs you don't use
- **Two pages side by side**, and a second account on the same site with its own sign-in
- **Translation on your computer:** the text of a page is not sent anywhere
- **Screenshots:** an area, the visible part or the whole page, with blur and arrows
- **Encrypted copy:** bookmarks, passwords, notes and settings in one file, for a new computer
- **Side panel:** messengers, mail and other sites next to the page

<sub>The screenshots show example data.</sub>

## Getting started

- **Windows 10 and 11:** Download `Vio-Setup` from [Releases](https://github.com/Djxxr/Vio/releases/latest) and open it.
- **Linux:** Download the AppImage, then `chmod +x Vio-*.AppImage && ./Vio-*.AppImage`. On the first start Vio adds itself to the app menu. There is also an rpm and a flatpak.

Windows may warn about an unknown publisher, because the file isn't signed with a paid certificate.

When there is a new version, Vio asks: update, not now or skip it. Nothing gets downloaded without your click. In the flatpak version it downloads the new package, checks it and opens it, and you click Install.

## Good to know

- **It's young.** Some extensions use Chrome functions that Vio doesn't have yet. It tells you when that happens.
- **Remember the master password.** Vio can't recover it. Without it the vault stays locked.
- **Tor windows are not Tor Browser.** They send traffic through Tor, but Tor Browser protects better against fingerprinting.

## Building

Electron, React and TypeScript:

    npm ci
    npm run electron:dev

More: [Building](docs/BUILDING.md) | [Architecture](docs/ARCHITECTURE.md)
