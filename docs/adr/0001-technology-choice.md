# ADR 0001: Technology choice

Status: Accepted
Date: 2026-12-21

## Context
The app must be usable on iOS, Android, Windows and Linux (see [PRD 0001](../prd/0001-song-presenter.md)). The owner needs only a simple viewer-style app, installable on a device, not store distribution or deep native integration. Needs: list/detail layout, chords positioned above lyrics, text editing, local storage of `.spt` songs and playlists, fullscreen presentation.

## Decision drivers
- One codebase for all four platforms with no per-platform build/signing pipeline
- Simplicity; no store accounts or native toolchains
- Installable on the device (icon, standalone window)
- Works offline

## Options
1. **Progressive Web App (PWA)** – web app with a web app manifest and a service worker; Chrome/Edge show an "Install" icon on desktop and Android, Safari on iOS offers "Add to Home Screen".
2. **Flutter** – native apps on all four platforms; requires per-platform builds, store accounts for iOS/Android, a new language (Dart).
3. **Tauri 2 / Compose Multiplatform / MAUI / React Native** – heavier native pipelines; MAUI and React Native lack official Linux support.

## Decision
**PWA** written in TypeScript. It covers all four platforms with a single codebase, deploys as static files (any static hosting), updates automatically, and needs no store or native toolchain. Chord-above-lyrics layout is straightforward in HTML/CSS.

UI framework: see [ADR 0003](0003-ui-framework.md).

## Consequences
- **Offline:** service worker caches the app shell; songs are stored locally in IndexedDB.
- **Songs and playlists:** imported/exported as `.spt` files via file input / drag & drop (File System Access API where available, e.g. Chromium desktop); data is per-device unless sync is added later.
- **iOS caveats:** install is manual via Share → Add to Home Screen; Safari may evict storage of rarely used sites (mitigated by installing to home screen and offering export/backup).
- **Linux/Windows:** install via Chrome/Edge/Chromium; Firefox desktop does not support PWA install.
- **Fullscreen/keep-awake:** Fullscreen API and Screen Wake Lock API are available on current browsers (support on iOS to be verified).
- HTTPS is required for service workers and install (provided by GitHub Pages).
- Native stores and deep OS integration (e.g. registering `.spt` file association everywhere) are out of scope; can be revisited by wrapping the PWA (Capacitor, Tauri) if ever needed.

## Hosting
**GitHub Pages** (free for public repositories, HTTPS included). Deployed by a GitHub Actions workflow (`.github/workflows/deploy.yml`) as static files under `https://srekis.github.io/song-presenter/`; one-time manual step: repository Settings → Pages → Source = GitHub Actions. The repository must be public for Pages on the free plan. A custom domain is optional.

**Update:** the app is additionally (and primarily) served from **Firebase Hosting** (`https://song-presenter.web.app/`, free Spark plan, deployed by `.github/workflows/deploy.yml` with a service-account secret; manual `pnpm deploy:hosting` also works) so that the Firebase Auth `authDomain` is the same origin as the app, see [ADR 0004](0004-shared-library-firestore.md). GitHub Pages is kept only as a redirect page to the new origin (so old links, invites and installed PWAs still lead somewhere).

## Related
- Data sync between devices: see [ADR 0002](0002-sync-via-cloud-storage.md).
- UI framework: Angular, see [ADR 0003](0003-ui-framework.md).
