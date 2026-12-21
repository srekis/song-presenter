# Song Presenter

Multiplatform app (iOS, Android, Windows, Linux) for viewing, presenting and editing songs with chords. See `docs/prd/0001-song-presenter.md` for the specification.

## Rules
- **Never commit automatically.** Do not run `git commit`/`git push` unless the user explicitly asks for it in that message. Leave changes in the working tree.
- Development is documented in `docs/`: ADRs in `docs/adr/` (`NNNN-title.md`), PRDs in `docs/prd/` (`NNNN-title.md`). Record significant architectural decisions as an ADR and features/requirements as a PRD; extend the existing documents rather than duplicating them.
- Song format (`.spt`) is defined in the PRD; keep the PRD and the parser in sync.
