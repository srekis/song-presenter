# PRD 0001: Song Presenter

Status: Draft (initial specification, to be extended)

## Goal
A multiplatform application running on iOS, Android, Windows and Linux that serves as a viewer of songs with chords.

## Song format (`.spt`)
- Plain text, file extension `.spt`, ChordPro-like.
- Chords are written in square brackets at the exact place in the text where they are played: `toto j[D]e text [C]kde jsou [Em] akordy`.
- Chord names: sharps/flats, suffixes (`7`, `maj7`, `sus4`, ...), slash chords (`D/F#`). A bare uppercase `M` suffix means minor (`EM` = `Em`).
- Directives on their own line, `{name: value}`:
  - `{title: ...}` (`{t:}`) and `{subtitle: ...}` (`{st:}`) – song title and subtitle (e.g. author/band); the title is taken from the file, not from its name.
  - `{c: ...}` (`{comment: ...}`) – section marker shown as a heading (`V1`, `chorus`, `bridge`, `chorus - solo / acapela`).
  - Other directives are preserved unchanged.
- Repeat markers `|:` and `:|` are ordinary text.
- Example:

```
{title: UKÁZKOVÁ PÍSEŇ}
{subtitle: INTERPRET}

{c:V1}
[EM]TRA [C]LA LA [G]LA[D/F#],
TRALALA TRALALA

{c:bridge}
|: LA [G]LA LA, [D/F#]LA LA LA [Em]LA :|
```

## Layout
- **Left panel:** list of songs.
- **Main area:** presents and edits the selected song.

## Features
1. Song list (library) of `.spt` files.
2. Playlists: create and manage playlists of songs. An existing playlist can be edited (rename, tick/untick songs from the whole library; new songs are appended, manual order kept), and songs selected in selection mode can be bulk-added to a playlist (duplicates skipped).
3. Presentation of the selected song (lyrics with chords).
4. Editing of the selected song.
5. Shared library for a closed group: invited members edit any song and see changes immediately, with history and offline support (Firebase Firestore, see ADR 0004; supersedes ADR 0002).
6. Live session (“follow the leader”): in a shared library one member can lead a session; followers’ devices automatically switch to the same song (and transpose) in real time (ADR 0005).

## Target platforms
iOS, Android, Windows, Linux, delivered as an installable PWA (see ADR 0001).

## Process
- Development is accompanied by ADR documents (`docs/adr/`) and PRD documents (`docs/prd/`).
- This specification will be extended gradually.

## Open questions
- Technology: PWA on GitHub Pages (ADR 0001), Angular (ADR 0003).
- Further `.spt` directives (key, capo, tempo, links such as a YouTube URL), rendering of repeat markers.
- Sharing: see ADR 0004 (Firestore, closed group by invitation).
- Playlists are shared within the library (Firestore) and stored locally in IndexedDB when not signed in.
- Playlist links: the Share entry of the playlist actions menu (the ▾ next to the ＋ button); the same menu always offers "Open playlist from link", which takes a pasted link and runs the same flow as opening it in the browser copies `<origin><base>#/playlist/<libraryId>/<playlistId>`. The link carries identifiers only and works for members of that shared library: signed-out users are asked to sign in first (the link survives the sign-in redirect), non-members and missing/deleted playlists get an error message, and the app then selects the playlist and clears the search. Local playlists cannot be shared (entry disabled with an explanation).
- Presentation features (transposition, font size, auto-scroll, fullscreen).
