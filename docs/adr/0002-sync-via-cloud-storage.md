# ADR 0002: Data sync via user's cloud storage

Status: Superseded by [ADR 0004](0004-shared-library-firestore.md)
Date: 2026-12-21

## Context
Songs and playlists must be synchronized between the user's devices ([PRD 0001](../prd/0001-song-presenter.md)). The app is a static PWA on GitHub Pages ([ADR 0001](0001-technology-choice.md)), so there is no backend of our own and we want to keep it that way.

## Decision drivers
- No own server or database to run or pay for
- Data stays in the user's own account
- Works from a browser-only app (OAuth in the client, CORS-enabled API)
- Offline-first: the app works without network and syncs later

## Options
1. **User's cloud storage (Google Drive, Dropbox, ...)** – the app talks directly to the provider API.
2. Own backend + database – full control, but hosting, auth and cost.
3. Manual export/import of files – no sync.

## Decision
Option 1. Local IndexedDB stays the primary store (offline-first); a sync layer mirrors it to a folder in the user's cloud storage.

- **Provider abstraction:** a `SyncProvider` interface (list, read, write, delete, change detection) with one implementation per provider. First: **Google Drive** (decided), then **Dropbox**; others can be added later.
- **Authorization:** OAuth 2.0 authorization code flow with PKCE, executed entirely in the browser (no client secret, no backend).
- **Access scope:** minimal – Google Drive `drive.file` or `appDataFolder` (non-sensitive scopes, no Google app verification review); Dropbox app folder. Decided: **app-private folder** (Drive `appDataFolder`, scope `drive.appdata`) – hidden from the user's Drive UI and protected from accidental deletion; the trade-off is that `.spt` files cannot be edited in other tools directly (export from the app instead).
- **Remote layout:** one `.spt` file per song plus a `playlists.json` file.
- **Conflict handling:** compare per-file modification time/revision; last writer wins by default; when both sides changed since the last sync, keep both (the conflicting copy is saved as a separate song) so no data is lost.
- **Sync triggers:** on app start, on change (debounced) and via a manual "Sync now" button.

## Consequences
- No backend to operate; user data lives in the user's own account.
- Each provider needs an OAuth client registration (Google Cloud project, Dropbox app) and its tokens are stored in the browser; refresh-token handling per provider differs.
- Background sync while the app is closed is not reliable in PWAs (especially iOS); sync happens when the app is opened.
- Real-time collaboration is out of scope.

## Follow-ups
- Register a Google Cloud project and OAuth client (web, PKCE) for the GitHub Pages origin.
- Ensure the app offers `.spt` export/import so data is not locked into the hidden folder.
