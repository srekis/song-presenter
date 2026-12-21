# ADR 0005: Live presentation session ("follow the leader")

Status: Accepted
Date: 2026-12-21

## Context
During playing/rehearsal one person chooses songs and everyone else needs to see the same song on their own device. The app already has a shared library on Firebase Firestore with realtime `onSnapshot` listeners and offline persistence (ADR 0004), and no own backend.

## Decision
Add a **live session** document per shared library:

`libraries/{libraryId}/sessions/{sessionId}` (well-known `sessionId = "main"`)

Fields: `leaderUid`, `leaderName`, `songId`, `playlistId`, `transpose`, `updatedAt`, `active`.

- A member can **lead**: client writes the document with `active: true` and their uid, and updates it on song/playlist/transpose change (a few writes per minute).
- Other members **follow**: they listen via `onSnapshot`; when `following` is enabled locally, the app selects the leader's song/playlist and applies the leader's transpose. A follower can unfollow (manual browsing) or follow again.
- **Stop**: leader writes `active: false`. The owner may also stop an abandoned active session. Rules enforce that only the leader updates an active session.
- No per-pixel scroll sync (devices differ). The shared unit is song + transpose (and playlist context); section/scroll ratio can be added later.
- No Cloud Functions, no extra backend; reuses the existing Firestore channel. Offline: listener delivers the last known state when reconnected.

## Consequences
- Realtime "everyone on the same song" works on all platforms with the existing shared library.
- Conflicts of two leaders: last writer wins, but UI shows the leader name; rules prevent non-leaders from overwriting an active session (they must stop it first / owner stops abandoned one).
- Extra Firestore document + listener per active shared library (negligible cost).
- Requires deploying updated `firestore.rules`.

## Alternatives considered
- Store `currentSongId` on the playlist: mixes content with playback state, awkward across playlists. Rejected.
- Peer-to-peer/WebRTC: no backend fits, but unreliable on mobile and complex. Rejected.
