# ADR 0008: Startup cleanup of live-session documents

Status: Accepted (extends ADR 0007)

## Context
ADR 0007 moved live sessions from one `sessions/main` document to one `sessions/{uid}` document per leader. Clients watch the whole `sessions` collection, so a leftover `main` document with an active flag still appears as an extra leader — duplicating the "Follow: name" button for the same user. Likewise, closing the app while presenting leaves the user's own session document active for the next start.

Active sessions of other members must not be cleared on startup: a device joining later still needs to see and follow an ongoing presentation.

## Decision
- On the first `sessions` snapshot after a shared library session starts, the client deactivates (`active: false`, via `planStopSession`) every active session document whose id does not equal its `leaderUid` (legacy `main` and other malformed documents), plus the current user's own active document unless this session instance already began presenting.
- Valid active documents of other members are left untouched, so followers can still join them.
- Each cleanup write is committed separately and failures are ignored: Firestore rules only allow a user to stop their own session or, for the library owner, an abandoned one.
- `activeLeaders` additionally ignores documents with `id !== leaderUid` and deduplicates by `leaderUid` (newest `updatedAtMs` wins), guaranteeing one follow control per user even if a legacy document arrives after startup cleanup.

## Consequences
- Duplicate "Follow" buttons from old `main` documents no longer appear, and a user's own stale presenting state is cleared when the app restarts.
- Session documents are deactivated rather than deleted, since Firestore rules disallow deletes on `sessions`.
