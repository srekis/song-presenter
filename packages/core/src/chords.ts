import type {Song} from './types.js';

const SharpNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FlatNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
// Czech/German notation: H = B natural, B = Bb.
const SharpNamesCzech = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'] as const;
const FlatNamesCzech = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'B', 'H'] as const;
const Natural: Record<string, number> = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11};

const Note = /^([A-H])([#b]?)/;

function usesCzechNote(chord: string): boolean {
    // Czech notation uses H for B natural (and B for Bb). Presence of H is an unambiguous marker.
    // Guard against English words like "Hello" being mistaken for an H chord.
    return /(^|\/)H(?![eilnoruy])(?:[#b]?(?:$|[mM0-9()+#b/ø°Δ]|sus|dim|aug|add|maj|min|no))/.test(chord);
}

function transposeNote(note: string, semitones: number, preferFlats: boolean, czech: boolean): {name: string; length: number} | undefined {
    const m = Note.exec(note);
    if (!m) {
        return undefined;
    }
    const letter = m[1] as string;
    // Avoid parsing English words starting with H (e.g. "Hello") as chords.
    if (letter === 'H') {
        const rest = note.slice(m[0].length);
        if (rest !== '' && !/^(?:[mM0-9()+#b/ø°Δ]|sus|dim|aug|add|maj|min|no)/.test(rest)) {
            return undefined;
        }
    }
    const base = Natural[letter];
    if (base === undefined) {
        return undefined;
    }
    let accidental = 0;
    if (m[2] === '#') {
        accidental = 1;
    } else if (m[2] === 'b') {
        accidental = -1;
    }
    // In Czech/German notation plain B means Bb.
    const semitone = czech && letter === 'B' && m[2] === '' ? 10 : base + accidental;
    const index = (((semitone + semitones) % 12) + 12) % 12;
    let names: ReadonlyArray<string>;
    if (czech) {
        names = preferFlats ? FlatNamesCzech : SharpNamesCzech;
    } else {
        names = preferFlats ? FlatNames : SharpNames;
    }
    return {name: names[index] as string, length: m[0].length};
}

/**
 * Transposes a chord symbol (root, suffix, optional slash bass) by a number of semitones.
 * Unknown tokens are returned unchanged.
 */
export function transposeChord(chord: string, semitones: number, preferFlats = false, czech = usesCzechNote(chord)): string {
    const root = transposeNote(chord, semitones, preferFlats, czech);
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
    const bass = transposeNote(bassSource, semitones, preferFlats, czech);
    if (!bass || bass.length !== bassSource.length) {
        return chord;
    }
    return `${root.name}${suffix}/${bass.name}`;
}

function songUsesCzech(song: Song): boolean {
    return song.lines.some((line) => line.kind === 'lyrics' && line.segments.some((s) => s.chord !== undefined && usesCzechNote(s.chord)));
}

/** Returns a new song with all chords transposed; flats are used when the source uses flats. */
export function transposeSong(song: Song, semitones: number): Song {
    const czech = songUsesCzech(song);
    const preferFlats =
        semitones < 0 ||
        song.lines.some((line) => line.kind === 'lyrics' && line.segments.some((s) => s.chord !== undefined && /^[A-GH]b/.test(s.chord)));
    return {
        ...song,
        lines: song.lines.map((line) =>
            line.kind !== 'lyrics'
                ? {...line}
                : {
                      kind: 'lyrics',
                      segments: line.segments.map((s) =>
                          s.chord === undefined ? {...s} : {...s, chord: transposeChord(s.chord, semitones, preferFlats, czech)},
                      ),
                  },
        ),
    };
}
