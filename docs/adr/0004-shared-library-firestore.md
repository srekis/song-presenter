# ADR 0004: Shared song library on Firebase (Firestore)

Status: Accepted
Date: 2026-12-21
Supersedes: [ADR 0002](0002-sync-via-cloud-storage.md)

## Context
Songs must be shared within a closed group (e.g. a band): every member can edit any song and everyone sees changes immediately. [ADR 0002](0002-sync-via-cloud-storage.md) (private Google Drive `appDataFolder`) cannot share data between users, and Drive/Dropbox folders offer no instant updates from a browser app. The app stays a static PWA on GitHub Pages ([ADR 0001](0001-technology-choice.md)); we do not want to run our own server.

## Decision drivers
- Near-instant propagation of edits to all members, on all platforms including iOS
- Closed group: only invited people can read or write
- Offline-first (rehearsals without signal); edits made offline must not be lost
- No own backend, free tier sufficient for a small group
- Protection against accidental or malicious overwrites (everyone can edit everything)

## Options considered
See the discussion in the conversation: Firestore, Supabase, Dropbox shared folder, Google Drive shared folder, local synced folder (File System Access API, not on mobile), GitHub repo. Firestore chosen by the owner: real-time listeners, built-in offline persistence, no project pausing on the free plan, Angular integration via `@angular/fire`.

## Decision
Use **Firebase Authentication (Google sign-in) + Cloud Firestore**, accessed directly from the PWA, with security rules as the only server-side logic (stay on the free Spark plan; **no Cloud Functions**, they need the paid Blaze plan).

### Data model
```
libraries/{libraryId}                       { name, ownerUid, createdAt }
libraries/{libraryId}/members/{uid}         { role: 'owner' | 'editor', displayName, joinedAt, inviteCode? }
libraries/{libraryId}/songs/{songId}        { source, title, subtitle?, version, updatedAt, updatedBy, deleted? }
libraries/{libraryId}/songs/{songId}/revisions/{revisionId}   { source, version, updatedAt, updatedBy }
libraries/{libraryId}/playlists/{playlistId}                  { name, songIds[], version, updatedAt, updatedBy }
invites/{code}                              { libraryId, createdBy, expiresAt }
```
- `title`/`subtitle` are cached from the `.spt` source on save (source stays the single truth) so the list can be sorted/searched without parsing.
- Songs are soft-deleted (`deleted: true`) so a deletion can be undone from history.

### Access (Firestore security rules, kept in `firestore.rules`)
- Only members read/write `songs`, `revisions`, `playlists` of their library.
- Only the owner changes `libraries/{id}` and `members` (remove a member) and creates/revokes `invites`.
- Joining: the invited user creates their own `members/{uid}` document with the `inviteCode`; the rule verifies that `invites/{code}` exists, belongs to this library and is not expired (rules can `get()` the invite, no function needed).
- `revisions` are create-only (immutable history).

### Invitations
The owner creates an invite code/link (`https://srekis.github.io/song-presenter/#/join/CODE`, expiry e.g. 7 days). After Google sign-in the invitee opens the link and becomes an `editor`. The owner can rotate/revoke invites and remove members.

### Real-time and offline
- `onSnapshot` listeners on songs and playlists of the active library; Firestore persistent local cache (IndexedDB, multi-tab) provides offline reading and queued writes.
- The existing storage abstraction stays: `LocalStorage` (IndexedDB, works without sign-in) and `SharedLibrary` (Firestore). Sign-in is optional; a signed-in user can upload their local songs into a shared library.

### Concurrent edits
Optimistic concurrency per song: each save writes `version = base + 1` together with a new `revisions` document in one batch; the rule rejects a write unless `version == resource.data.version + 1`. If someone saved meanwhile (also for edits queued offline), the write is rejected and the app shows a conflict dialog (keep mine / take theirs / compare), keeping the local text until resolved. No character-level collaborative editing (CRDT) – out of scope.

### History
Every save creates a revision; the UI offers "history" with restore (a restore is a new save). Revisions are kept without automatic pruning (text is small); a client-side cleanup can be added later.

## Consequences
- ADR 0002 is superseded. Google Drive sync is dropped; `.spt` import/export (and later a whole-library export) remain as backup and for leaving the service.
- The Firebase web config is not a secret and may be committed; protection is the security rules (optionally Firebase App Check later). Never commit service-account keys.
- Free Spark plan limits (≈50k reads / 20k writes per day, 1 GiB) are ample for a group of tens of people; the persistent cache keeps reads low. Monitor usage.
- Data lives at Google (region to be chosen once, e.g. `eur3`).
- Google sign-in inside an installed iOS PWA is blocked by Apple/Google (home-screen WKWebView cannot host OAuth popups or return redirect results). Installed apps therefore use `signInWithRedirect` directly and show guidance to open the app in Safari on iPhone; the local library works offline in the installed PWA. Email-link sign-in remains a possible future fallback, but on iOS it also opens in Safari.
- Rules need tests (Firebase emulator + `@firebase/rules-unit-testing`) so access can't silently regress; the emulator needs Java.
- Members can edit or delete any song; protection is history and soft delete, not permissions. Per-song locking is not planned.

## Manual steps for the owner (cannot be automated here)
1. Create a Firebase project in the console; enable Firestore (choose region) and Authentication → Google.
2. Add `srekis.github.io` to Authentication → Settings → Authorized domains.
3. Register a Web app and give the web config (apiKey, projectId, ...) to the app via a committed `environment` file.
4. Deploy `firestore.rules` (`firebase deploy --only firestore:rules`) or paste into the console.

## Open points
- Library creation UX: one default library per owner vs. several (data model supports several).
- Whether read-only members are needed (role `viewer`); not planned now.
