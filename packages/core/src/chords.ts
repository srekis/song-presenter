import type {Song} from './types.js';

const SharpNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FlatNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const Natural: Record<string, number> = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11};

const Note = /^([A-G])([#b]?)/;

function transposeNote(note: string, semitones: number, preferFlats: boolean): {name: string; length: number} | undefined {
    const m = Note.exec(note);
    if (!m) {
        return undefined;
    }
    const base = Natural[m[1] as string];
    if (base === undefined) {
        return undefined;
    }
    let accidental = 0;
    if (m[2] === '#') {
        accidental = 1;
    } else if (m[2] === 'b') {
        accidental = -1;
    }
    const index = (((base + accidental + semitones) % 12) + 12) % 12;
    const names = preferFlats ? FlatNames : SharpNames;
    return {name: names[index] as string, length: m[0].length};
}

/**
 * Transposes a chord symbol (root, suffix, optional slash bass) by a number of semitones.
 * Unknown tokens are returned unchanged.
 */
export function transposeChord(chord: string, semitones: number, preferFlats = false): string {
    const root = transposeNote(chord, semitones, preferFlats);
    if (!root) {
        return chord;
    }
    if (semitones === 0) {
        return chord;
    }
    const rest = chord.slice(root.length);
    const slash = rest.indexOf('/');
    // A bare uppercase `M` suffix means minor (`EM` = `Em`); `M7`, `maj7` etc. are kept.
    const fixSuffix = (suffix: string): string => (suffix === 'M' ? 'm' : suffix);
    if (slash === -1) {
        return root.name + fixSuffix(rest);
    }
    const suffix = fixSuffix(rest.slice(0, slash));
    const bassSource = rest.slice(slash + 1);
    const bass = transposeNote(bassSource, semitones, preferFlats);
    if (!bass || bass.length !== bassSource.length) {
        return chord;
    }
    return `${root.name}${suffix}/${bass.name}`;
}

/** Returns a new song with all chords transposed; flats are used when the source uses flats. */
export function transposeSong(song: Song, semitones: number): Song {
    const preferFlats =
        semitones < 0 ||
        song.lines.some((line) => line.kind === 'lyrics' && line.segments.some((s) => s.chord !== undefined && /^[A-G]b/.test(s.chord)));
    return {
        ...song,
        lines: song.lines.map((line) =>
            line.kind !== 'lyrics'
                ? {...line}
                : {
                      kind: 'lyrics',
                      segments: line.segments.map((s) =>
                          s.chord === undefined ? {...s} : {...s, chord: transposeChord(s.chord, semitones, preferFlats)},
                      ),
                  },
        ),
    };
}
