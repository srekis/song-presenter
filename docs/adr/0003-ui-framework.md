# ADR 0003: UI framework and build tool

Status: Accepted
Date: 2026-12-21

## Context
The app is a TypeScript PWA hosted on GitHub Pages ([ADR 0001](0001-technology-choice.md)) with offline storage and Google Drive sync ([ADR 0002](0002-sync-via-cloud-storage.md)). The UI is a list/detail layout: song list and playlists on the left, presentation and editing of a song in the main area. Chords must be rendered above lyrics at exact character offsets, and the editor must handle text with `[chord]` markup.

## Decision drivers
- Small bundle and fast start (offline-first PWA, mobile devices)
- Low boilerplate for a small app maintained by one developer
- Good fit for reactive state (song library, playlists, sync status)
- First-class TypeScript support
- Mature PWA tooling (manifest, service worker generation)
- Static output deployable to GitHub Pages (no server rendering)

## Options
| | Svelte 5 | Preact | React | SolidJS | Plain TS + Lit |
|---|---|---|---|---|---|
| Bundle size | very small (compiled) | very small (~4 kB runtime) | larger (~40 kB) | small | small |
| Boilerplate | low | medium (hooks) | medium (hooks) | low-medium | medium-high |
| Reactivity | built-in (runes) | hooks / signals | hooks | fine-grained signals | manual / signals |
| Ecosystem | medium, growing | uses React ecosystem via compat | largest | smaller | small |
| Learning curve | low | low if React known | low if known | medium | medium |

Build tool: **Vite** in all cases (dev server, static build, `vite-plugin-pwa` for manifest and service worker via Workbox). Only a static SPA is needed, so no meta-framework (SvelteKit/Next) is required.

## Initial proposal (superseded, see Decision)
**Svelte 5 + TypeScript + Vite** with `vite-plugin-pwa`.

- Compiled output gives the smallest bundle and fast startup on phones.
- Built-in reactivity and stores keep state code short (library, playlists, sync status).
- Component syntax is close to plain HTML/CSS, which suits the chord-over-lyrics layout.
- Domain logic (`.spt` parser, transposition, sync) is written as framework-independent TypeScript modules, so the UI layer stays replaceable.

Runner-up: **Preact**, if React familiarity or React libraries matter more than bundle size and ergonomics.

## Consequences
- Smaller ecosystem than React for ready-made components; the app needs few, so this is acceptable.
- Tests: Vitest for the parser and logic, Playwright for end-to-end/PWA checks (to be confirmed in a later ADR if needed).
- Lint/format: ESLint + Prettier (or Biome) with `svelte-check` for type checking.
- Repository layout: `src/lib` for framework-independent logic, `src/ui` for components.

## Experiment results (2026-12-21, figures after adapting to the ChordPro-like `.spt` format)
The same app (song list + search, presentation with chords above lyrics, transpose, font size, fullscreen, wake lock, editor with live preview, playlists, `.spt` import/export, PWA) was implemented three times on top of the shared `@song-presenter/core` (`apps/angular`, `apps/react`, `apps/svelte`). All three pass lint, tests and build. None was verified manually in a browser (drawer, drag & drop, fullscreen, wake lock, install, real IndexedDB).

| | Angular 22 | React 19 | Svelte 5 |
|---|---|---|---|
| JS (raw / gzip) | 157.9 kB / 46.6 kB | 237.7 kB / 75.5 kB | 73.2 kB / 28.2 kB |
| First load (gzip, JS+CSS+HTML) | ~47 kB | ~78 kB | ~30 kB |
| Hand-written source (lines) | ~1 270 | ~1 340 | ~1 300 |
| Tests (count) | 48 | 47 | 48 |

Qualitative notes (from the implementing agents):
- **Angular:** most ceremony (DI, abstract-class tokens, templates/styles per component, casts on native inputs), but signals, `linkedSignal` and new control flow are pleasant and no RxJS was needed. No glob import for samples (manual list). Its `lint` script is only a type check; real linting comes from the root ESLint.
- **React:** manual wiring (reducer, context, effects, `useMemo`/`useCallback`) and strict hooks lint; largest bundle (runtime ~190 kB raw).
- **Svelte:** least boilerplate; a `Library` rune class held state and persistence and was easy to unit-test. Friction: `*.svelte.ts` needed an ESLint parser rule (fixed in root config), `$state` proxies are not structured-cloneable for IndexedDB, whitespace between inline elements affects chord layout.

Shared findings for all variants:
- Real IndexedDB code is untested (no `fake-indexeddb`); playlists use `prompt`/`confirm`; editor does not warn about unsaved changes.
- Per-variant effort was similar; the difference is mostly bundle size and amount of boilerplate, not feature capability.

## Decision
**Angular** (standalone components, signals, zoneless, `@angular/service-worker`), TypeScript, pnpm workspaces. Accepted by the owner on 2026-12-21 after the experiment: the size and boilerplate differences were not large enough to outweigh Angular's structure and the owner's familiarity with it; first load stays under 50 kB gzip.

Consequences:
- `apps/angular` is the shipped app; `apps/react` and `apps/svelte` were removed after the experiment (their results stay in the table above for the record).
- Framework-independent logic stays in `@song-presenter/core` (`.spt` parser, transposition, fit-to-page search), so the UI remains replaceable.
- Demo songs are imported by name (no glob import in Angular); only `samples/skakal-pes.spt` is kept in the repository, other songs are user data and not published.
- Deployment: GitHub Pages from GitHub Actions (see [ADR 0001](0001-technology-choice.md)).
