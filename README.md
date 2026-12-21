# Song Presenter

A web app (installable PWA) for viewing, presenting and editing songs with chords. Songs are stored in a simple text format (`.spt`); the app can transpose chords, fit a song onto one screen and navigate between songs with arrow keys or swipes.

Live: https://srekis.github.io/song-presenter/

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

One-time setup: repository Settings -> Pages -> Source = **GitHub Actions**.

## Layout

- `apps/angular` - the Angular app (PWA)
- `packages/core` - `.spt` parser/serializer, transposition, font fitting
- `samples` - demo songs bundled into the app
