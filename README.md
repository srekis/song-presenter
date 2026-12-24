# Song Presenter

A web app (installable PWA) for viewing, presenting and editing songs with chords. Songs are stored in a simple text format (`.spt`); the app can transpose chords, fit a song onto one screen and navigate between songs with arrow keys or swipes.

Live: https://song-presenter.web.app/ (Firebase Hosting; the GitHub Pages build at https://srekis.github.io/song-presenter/ is the legacy deployment)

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

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`: lint, test, build with `BASE_PATH=/song-presenter/` and publish to GitHub Pages. Pull requests run `ci.yml` (no deploy).

Firebase Hosting (the primary origin, needed so the Google sign-in redirect works in the installed iOS PWA, see ADR 0004) is deployed manually after `firebase login`: `pnpm deploy:hosting` (builds with `BASE_PATH=/` and runs `firebase deploy --only hosting`).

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
