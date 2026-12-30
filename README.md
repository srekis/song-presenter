# Song Presenter

A web app (installable PWA) for viewing, presenting and editing songs with chords. Songs are stored in a simple text format (`.spt`); the app can transpose chords, fit a song onto one screen and navigate between songs with arrow keys or swipes.

Live: https://song-presenter.web.app/ (Firebase Hosting; https://srekis.github.io/song-presenter/ only redirects there)

## Song format (`.spt`)

Plain text, ChordPro-like:

```
{title: Song title}
{subtitle: Author or band}

{c: Verse 1}
[Am]Chords go in [G]square brackets right [C]before the syllable
```

- `{title: ...}` / `{subtitle: ...}` - song header.
- `{c: ...}` (or `{comment: ...}`) - section heading such as V1, chorus, bridge.
- `[Chord]` - chord placed above the text that follows it.
- Everything else is lyrics; blank lines are kept. See `samples/skakal-pes.spt`.

## Development

Requires Node 24 and pnpm (version pinned in `package.json`).

```sh
pnpm install
pnpm --filter @song-presenter/angular dev   # dev server
pnpm lint
pnpm test
pnpm build
```

## Release / deploy

`scripts/release.sh` (also `make release`) releases the current work:

```sh
./scripts/release.sh "Commit message"
# or
make release
```

- **On a feature branch**: updates local `main` from `origin/main`, commits everything on the current branch, pushes the branch, merges `main` into it, runs lint + tests, then squash-merges the branch into a single commit on `main`, deletes the branch (local + remote) and pushes `main`.
- **On `main`**: runs lint + tests and pushes `main`.

The push to `main` triggers the GitHub deploy workflow. The squash step means the feature-branch work lands on `main` as one commit (the message argument, default `Release`).

Every push to `main` runs `.github/workflows/deploy.yml`: lint, test, build with `BASE_PATH=/`, deploy to Firebase Hosting (secret `FIREBASE_SERVICE_ACCOUNT`, a service account with the *Firebase Hosting Admin* role), then publish a redirect page (`.github/pages-redirect/`) to the legacy GitHub Pages origin, which forwards to Hosting keeping the `#` hash (invite links) and removes the old service worker. Pull requests run `ci.yml` (no deploy). Manual deploy: `pnpm deploy:hosting` after `firebase login`.

Each deploy is versioned `YYYY.MM.DD.<run number>`: `apps/angular/scripts/write-build-info.mjs` writes it (with the short commit) into `src/app/build-info.ts` before the build, the app shows it in the sidebar footer, and the `tag` job pushes the git tag `v<version>` on the deployed commit. The committed `build-info.ts` holds the `dev` placeholder.

One-time setup: repository Settings -> Pages -> Source = **GitHub Actions**.

## Layout

- `apps/angular` - the Angular app (PWA)
- `packages/core` - `.spt` parser/serializer, transposition, font fitting
- `samples` - demo songs bundled into the app

## Sharing

Songs can be shared with a closed group through a shared library on Firebase (Firestore); see `docs/adr/0004-shared-library-firestore.md`. Sharing is optional: without signing in the app keeps working fully offline with the local library ("Místní knihovna").

- **Sign in**: "Přihlásit se přes Google" in the sidebar header. Firebase is loaded only after signing in (or when a previous sign-in is restored).
- **Create a library**: library switcher -> "Nová sdílená knihovna…". You become its owner.
- **Invite people**: "Sdílení" -> "Vytvořit pozvánku" gives a link `<site>/#/join/<code>` valid for 7 days. The invitee opens it, signs in and confirms. The owner can remove members; editors can leave. The link is only shown right after creation (invites cannot be listed).
- **Upload local songs**: "Sdílení" -> "Nahrát místní písně do sdílené knihovny" (exact duplicates are skipped).
- **History and trash**: every save is a revision ("Historie" in the song view, "Obnovit" saves it as a new version). "Smazat" moves a song to the trash ("Sdílení" -> "Koš"). Concurrent edits are detected; a dialog offers keep mine / take theirs / compare.

Owner setup in Firebase (already done for project `song-presenter`): Google sign-in enabled, authorized domains `song-presenter.web.app` (default) and `srekis.github.io`, Firestore created. Deploy the security rules after `firebase login` with `firebase deploy --only firestore:rules`. The web config in `apps/angular/src/environments/firebase.ts` is public by design; access is protected by the rules.
