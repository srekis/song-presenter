# ADR 0007: Multiple live-session leaders

Status: Accepted (extends ADR 0005)

## Context
ADR 0005 defined a single live session per shared library (`libraries/{libraryId}/sessions/main`) so one member could lead and others follow. In practice more than one person may need to present at the same time (e.g. parallel groups), and followers need to choose whom to follow.

## Decision
- Each leader publishes their own session document at `libraries/{libraryId}/sessions/{uid}` (document id = leader uid). This allows multiple active leaders at once.
- The client watches the whole `sessions` collection and shows every active leader.
- A follower can choose which active leader to follow; following one leader stops the follower's own presenting. Manual song selection / unfollow stops following (as before).
- Stopping presenting only deactivates the leader's own session document.

## Consequences
- No single global "main" session document; old `main` documents (if any) are ignored by the client.
- Firestore rules remain valid (they already require `leaderUid == auth.uid` for an active session and allow a leader/owner to stop it).
- UI shows one follow/presenting control per active leader.
