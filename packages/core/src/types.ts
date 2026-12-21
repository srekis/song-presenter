/** A piece of text, optionally preceded by a chord played at its start. */
export interface Segment {
    chord?: string;
    text: string;
}

/**
 * One line of a song body.
 * - `lyrics`: text with chords; an empty line is lyrics with `segments: []`.
 * - `comment`: `{c: ...}` / `{comment: ...}`, shown as a section heading (V1, chorus, bridge ...).
 * - `directive`: any other `{name: value}` directive, kept for round-trip.
 */
export type SongLine =
    | {kind: 'lyrics'; segments: Array<Segment>}
    | {kind: 'comment'; text: string}
    | {kind: 'directive'; name: string; value: string};

export interface Song {
    title: string;
    subtitle?: string;
    lines: Array<SongLine>;
}
