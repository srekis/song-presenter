import type {Segment, Song, SongLine} from './types.js';

function parseSegments(raw: string): Array<Segment> {
    const segments: Array<Segment> = [];
    let chord: string | undefined;
    let text = '';
    let i = 0;

    const flush = (): void => {
        if (chord !== undefined || text !== '') {
            segments.push(chord === undefined ? {text} : {chord, text});
        }
        chord = undefined;
        text = '';
    };

    while (i < raw.length) {
        const ch = raw[i];
        if (ch === '[') {
            const close = raw.indexOf(']', i + 1);
            if (close !== -1) {
                flush();
                chord = raw.slice(i + 1, close);
                i = close + 1;
                continue;
            }
        }
        text += ch;
        i++;
    }
    flush();
    return segments;
}

/** A whole line of the form `{name: value}` or `{name:value}` (value optional). */
const Directive = /^\s*\{\s*([A-Za-z_][A-Za-z0-9_-]*)\s*(?::(.*))?\}\s*$/;

/** Parses `.spt` source (ChordPro-like): directives in braces, chords in square brackets. */
export function parseSpt(source: string, fallbackTitle?: string): Song {
    let title: string | undefined;
    let subtitle: string | undefined;
    const lines: Array<SongLine> = [];
    // A blank line right after a title/subtitle directive is the header separator, not content.
    let afterHeader = false;

    for (const raw of source.split(/\r\n|\n/)) {
        const wasAfterHeader = afterHeader;
        afterHeader = false;
        const m = Directive.exec(raw);
        if (m) {
            const name = (m[1] as string).toLowerCase();
            const value = (m[2] ?? '').trim();
            if (name === 'title' || name === 't') {
                title = value;
                afterHeader = true;
            } else if (name === 'subtitle' || name === 'st') {
                subtitle = value;
                afterHeader = true;
            } else if (name === 'c' || name === 'comment') {
                lines.push({kind: 'comment', text: value});
            } else {
                lines.push({kind: 'directive', name, value});
            }
            continue;
        }
        if (wasAfterHeader && raw === '') {
            continue;
        }
        lines.push({kind: 'lyrics', segments: parseSegments(raw)});
    }

    const song: Song = {title: title || (fallbackTitle ?? ''), lines};
    if (subtitle) {
        song.subtitle = subtitle;
    }
    return song;
}

function serializeLine(line: SongLine): string {
    switch (line.kind) {
        case 'lyrics':
            return line.segments.map((s) => (s.chord === undefined ? s.text : `[${s.chord}]${s.text}`)).join('');
        case 'comment':
            return `{c: ${line.text}}`;
        case 'directive':
            return line.value === '' ? `{${line.name}}` : `{${line.name}: ${line.value}}`;
    }
}

/** Serializes a song back to `.spt` source (LF line endings). */
export function serializeSpt(song: Song): string {
    const header = [`{title: ${song.title}}`];
    if (song.subtitle) {
        header.push(`{subtitle: ${song.subtitle}}`);
    }
    return [...header, '', ...song.lines.map(serializeLine)].join('\n');
}
