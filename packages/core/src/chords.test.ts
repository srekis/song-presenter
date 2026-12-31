import {describe, expect, it} from 'vitest';
import {transposeChord, transposeSong} from './chords.js';
import {parseSpt} from './spt.js';

describe('transposeChord', () => {
    it.each([
        ['C', 2, 'D'],
        ['Am', 3, 'Cm'],
        ['G7', 5, 'C7'],
        ['Fmaj7', 7, 'Cmaj7'],
        ['Esus4', 1, 'Fsus4'],
        ['Bdim', 4, 'D#dim'],
        ['Cadd9', 11, 'Badd9'],
        ['F#m', 6, 'Cm'],
        ['D/F#', 2, 'E/G#'],
        ['C', 12, 'C'],
        ['A', -3, 'F#'],
    ])('transposes %s by %i to %s', (chord, n, expected) => {
        expect(transposeChord(chord, n)).toBe(expected);
    });

    it('uses flats when requested', () => {
        expect(transposeChord('C', 3, true)).toBe('Eb');
        expect(transposeChord('G/B', 4, true)).toBe('B/Eb');
    });

    it('reads flat input and wraps around', () => {
        expect(transposeChord('Bb7', 2)).toBe('C7');
        expect(transposeChord('Ab', -5)).toBe('D#');
    });

    it.each([
        ['EM', 2, 'F#m'],
        ['AM', 5, 'Dm'],
        ['EM/G', 3, 'Gm/A#'],
    ])('treats uppercase M suffix as minor: %s by %i to %s', (chord, n, expected) => {
        expect(transposeChord(chord, n)).toBe(expected);
    });

    it('keeps M7 and maj7 suffixes', () => {
        expect(transposeChord('CM7', 2)).toBe('DM7');
        expect(transposeChord('Cmaj7', 2)).toBe('Dmaj7');
    });

    it('returns the original text when not transposing', () => {
        expect(transposeChord('EM', 0)).toBe('EM');
    });

    it('transposes D/F# of the owner example', () => {
        expect(transposeChord('D/F#', 5)).toBe('G/B');
        expect(transposeChord('D/F#', 1, true)).toBe('Eb/G');
    });

    it('returns unknown tokens unchanged', () => {
        expect(transposeChord('N.C.', 2)).toBe('N.C.');
        expect(transposeChord('xyz', 5)).toBe('xyz');
        expect(transposeChord('', 3)).toBe('');
    });

    it('returns a chord with an invalid bass unchanged', () => {
        expect(transposeChord('D/x', 2)).toBe('D/x');
    });

    it('transposes Czech/German H notation (H = B natural, B = Bb)', () => {
        expect(transposeChord('Hm', 2)).toBe('C#m');
        expect(transposeChord('H', 1)).toBe('C');
        expect(transposeChord('H7', -1)).toBe('B7');
        expect(transposeChord('F#m', -2)).toBe('Em');
    });
});

describe('transposeSong', () => {
    const lyrics = (...segments: Array<{chord?: string; text: string}>) => ({
        kind: 'lyrics' as const,
        segments,
    });

    it('transposes every chord and keeps text, title, subtitle, comments and directives', () => {
        const song = parseSpt('{title: Píseň}\n{subtitle: Sub}\n{c:V1}\n{key: C}\na[C]b [Am]c\n\nd[G7]e');
        const up = transposeSong(song, 2);
        expect(up.title).toBe('Píseň');
        expect(up.subtitle).toBe('Sub');
        expect(up.lines).toEqual([
            {kind: 'comment', text: 'V1'},
            {kind: 'directive', name: 'key', value: 'C'},
            lyrics({text: 'a'}, {chord: 'D', text: 'b '}, {chord: 'Bm', text: 'c'}),
            lyrics(),
            lyrics({text: 'd'}, {chord: 'A7', text: 'e'}),
        ]);
    });

    it('normalises EM from the owner format when transposing', () => {
        expect(transposeSong(parseSpt('[EM]x [D/F#]y'), 2).lines).toEqual([lyrics({chord: 'F#m', text: 'x '}, {chord: 'E/G#', text: 'y'})]);
    });

    it('does not mutate the input song', () => {
        const song = parseSpt('[C]x');
        transposeSong(song, 5);
        expect(song.lines[0]).toEqual(lyrics({chord: 'C', text: 'x'}));
    });

    it('prefers flats when transposing down or when the song uses flats', () => {
        expect(transposeSong(parseSpt('[E]x'), -1).lines[0]).toEqual(lyrics({chord: 'Eb', text: 'x'}));
        expect(transposeSong(parseSpt('[Bb]x'), 4).lines[0]).toEqual(lyrics({chord: 'D', text: 'x'}));
        expect(transposeSong(parseSpt('[Bb][C]x'), 1).lines[0]).toEqual(lyrics({chord: 'B', text: ''}, {chord: 'Db', text: 'x'}));
    });

    it('keeps Czech H/B notation across a whole song', () => {
        const song = parseSpt('{title: T}\n[G]a [Hm]b [Em]c [C]d');
        expect(transposeSong(song, 2).lines).toEqual([
            lyrics({chord: 'A', text: 'a '}, {chord: 'C#m', text: 'b '}, {chord: 'F#m', text: 'c '}, {chord: 'D', text: 'd'}),
        ]);
    });
});
