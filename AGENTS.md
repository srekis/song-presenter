# Song Presenter

Multiplatform app (iOS, Android, Windows, Linux) for viewing, presenting and editing songs with chords. See `docs/prd/0001-song-presenter.md` for the specification.

## Rules
- **Never commit automatically.** Do not run `git commit`/`git push` unless the user explicitly asks for it in that message. Leave changes in the working tree.
- Development is documented in `docs/`: ADRs in `docs/adr/` (`NNNN-title.md`), PRDs in `docs/prd/` (`NNNN-title.md`). PRD and ADR files are append-only records of decisions: **do not rewrite existing PRD/ADR files**; add a new numbered document when a decision/requirement changes or is added.
- When layout/UI changes, update user documentation (`docs/app-documentation.html` and `docs/app-documentation.en.html`) and regenerate screenshots in `docs/images/` to match the current layout.
- Song format (`.spt`) is defined in the PRD; keep the PRD and the parser in sync.
