import {readdirSync, readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {parseSpt, serializeSpt} from './spt.js';

const samplesDir = new URL('../../../samples/', import.meta.url);
const ownerSource = readFileSync(new URL('fixtures/owner-format.spt', import.meta.url), 'utf8');

describe('parseSpt: owner example', () => {
    const song = parseSpt(ownerSource);

    it('reads title and subtitle and does not keep them as lines', () => {
        expect(song.title).toBe('TRA LA LA');
        expect(song.subtitle).toBe('TEST BAND');
        expect(song.lines[0]).toEqual({kind: 'comment', text: 'V1'});
    });

    it('reads section comments with trimmed text', () => {
        const comments = song.lines.flatMap((l) => (l.kind === 'comment' ? [l.text] : []));
        expect(comments).toEqual(['V1', 'V2', 'chorus', 'bridge', 'chorus - solo / acapela', 'chorus - všichni']);
    });

    it('parses the first line with EM chord and keeps trailing space after a chord', () => {
        expect(song.lines[1]).toEqual({
            kind: 'lyrics',
            segments: [
                {chord: 'EM', text: 'LA LA, '},
                {chord: 'C', text: 'TRA LI LO'},
                {chord: 'G', text: 'LÁ'},
                {chord: 'D/F#', text: ', '},
            ],
        });
    });

    it('keeps repeat markers as ordinary text', () => {
        const bridge = song.lines.find((l) => l.kind === 'lyrics' && l.segments[0]?.text === '|: LA LA ');
        expect(bridge).toEqual({
            kind: 'lyrics',
            segments: [
                {text: '|: LA LA '},
                {chord: 'G', text: 'TRA TRA, '},
                {chord: 'D/F#', text: 'LI LO LA LI LO '},
                {chord: 'Em', text: 'MUM MUM'},
                {chord: 'C', text: ''},
            ],
        });
    });

    it('round-trips through serializeSpt', () => {
        expect(parseSpt(serializeSpt(song))).toEqual(song);
    });
});

describe('parseSpt', () => {
    it('parses lyrics with chords as before', () => {
        const song = parseSpt('toto j[D]e text [C]kde jsou [Em] akordy', 'Ukázka');
        expect(song.title).toBe('Ukázka');
        expect(song.lines).toEqual([
            {
                kind: 'lyrics',
                segments: [
                    {text: 'toto j'},
                    {chord: 'D', text: 'e text '},
                    {chord: 'C', text: 'kde jsou '},
                    {chord: 'Em', text: ' akordy'},
                ],
            },
        ]);
    });

    it('prefers the title directive over the fallback and accepts short forms', () => {
        const song = parseSpt('{t:Píseň 7}\n{st: Podtitul }\n[A]x', 'Jiný');
        expect(song.title).toBe('Píseň 7');
        expect(song.subtitle).toBe('Podtitul');
        expect(song.lines).toEqual([{kind: 'lyrics', segments: [{chord: 'A', text: 'x'}]}]);
    });

    it('uses the fallback title, or an empty title, when there is no title directive', () => {
        expect(parseSpt('[A]x', 'Záloha').title).toBe('Záloha');
        expect(parseSpt('[A]x').title).toBe('');
    });

    it('treats directive names case-insensitively and accepts comment', () => {
        const song = parseSpt('{TITLE: T}\n{Comment: Sloka 3 }\n{ C :Refrén}');
        expect(song.title).toBe('T');
        expect(song.lines).toEqual([
            {kind: 'comment', text: 'Sloka 3'},
            {kind: 'comment', text: 'Refrén'},
        ]);
    });

    it('preserves other directives lowercased and trimmed', () => {
        const song = parseSpt('{Key: Am }\n{capo:2}\n{soc}');
        expect(song.lines).toEqual([
            {kind: 'directive', name: 'key', value: 'Am'},
            {kind: 'directive', name: 'capo', value: '2'},
            {kind: 'directive', name: 'soc', value: ''},
        ]);
    });

    it('keeps empty lines as lyrics with no segments', () => {
        expect(parseSpt('[Am]první\n\n[G]třetí').lines).toEqual([
            {kind: 'lyrics', segments: [{chord: 'Am', text: 'první'}]},
            {kind: 'lyrics', segments: []},
            {kind: 'lyrics', segments: [{chord: 'G', text: 'třetí'}]},
        ]);
    });

    it('handles chords at the start and end of a line and consecutive chords', () => {
        expect(parseSpt('[F]slovo\nslovo[B7]\na[C][G]b').lines).toEqual([
            {kind: 'lyrics', segments: [{chord: 'F', text: 'slovo'}]},
            {kind: 'lyrics', segments: [{text: 'slovo'}, {chord: 'B7', text: ''}]},
            {
                kind: 'lyrics',
                segments: [{text: 'a'}, {chord: 'C', text: ''}, {chord: 'G', text: 'b'}],
            },
        ]);
    });

    it('preserves trailing spaces in lyrics', () => {
        expect(parseSpt('[A]abc  ').lines[0]).toEqual({
            kind: 'lyrics',
            segments: [{chord: 'A', text: 'abc  '}],
        });
    });

    it('accepts CRLF and LF identically', () => {
        const lf = '{title: X}\n\n{c:V1}\n[A]x\n[E]y';
        expect(parseSpt(lf.replace(/\n/g, '\r\n'))).toEqual(parseSpt(lf));
    });

    it('treats an unclosed bracket as plain text', () => {
        expect(parseSpt('ahoj [Am světe').lines[0]).toEqual({
            kind: 'lyrics',
            segments: [{text: 'ahoj [Am světe'}],
        });
        expect(parseSpt('[D]a [b').lines[0]).toEqual({
            kind: 'lyrics',
            segments: [{chord: 'D', text: 'a [b'}],
        });
    });

    it('treats a malformed directive as lyrics text', () => {
        expect(parseSpt('{title: Bez konce').lines).toEqual([{kind: 'lyrics', segments: [{text: '{title: Bez konce'}]}]);
        expect(parseSpt('{c:x} a text').lines[0]?.kind).toBe('lyrics');
    });

    it('returns one empty lyrics line and the fallback title for an empty source', () => {
        expect(parseSpt('', 'Prázdná')).toEqual({
            title: 'Prázdná',
            lines: [{kind: 'lyrics', segments: []}],
        });
    });
});

describe('serializeSpt', () => {
    it('writes title, subtitle, a blank line and the body', () => {
        const song = parseSpt('{title: Jedna}\n{subtitle: Dvě}\n\n{c:Sloka}\n{key: G}\n[G]třetí\n');
        expect(serializeSpt(song)).toBe('{title: Jedna}\n{subtitle: Dvě}\n\n{c: Sloka}\n{key: G}\n[G]třetí\n');
    });

    const sources = [
        '{title: A}\n\ntoto j[D]e text [C]kde jsou [Em] akordy',
        '{title: B}\n{subtitle: C}\n\n{c: V1}\n[Am]první\n\n[G]třetí\nbez akordů',
        '{title: D}\n\na[C][G]b[F#m7]\n{capo: 3}\nkonec [',
        '{title: E}\n\n\n[A]začíná prázdným řádkem',
    ];

    it.each(sources)('round-trips %j', (source) => {
        expect(serializeSpt(parseSpt(source))).toBe(source);
        expect(parseSpt(serializeSpt(parseSpt(source)))).toEqual(parseSpt(source));
    });

    it('normalizes CRLF to LF', () => {
        expect(serializeSpt(parseSpt('{title: T}\r\n\r\n[A]x\r\n[E]y'))).toBe('{title: T}\n\n[A]x\n[E]y');
    });

    it('round-trips an empty source', () => {
        const song = parseSpt('', 'Nic');
        expect(parseSpt(serializeSpt(song))).toEqual(song);
    });
});

describe('samples', () => {
    const files = readdirSync(samplesDir).filter((f) => f.endsWith('.spt'));

    it('finds the sample songs', () => {
        expect(files.length).toBeGreaterThanOrEqual(1);
    });

    it.each(files)('%s has a title and at least one chord', (file) => {
        const song = parseSpt(readFileSync(new URL(file, samplesDir), 'utf8'));
        expect(song.title).not.toBe('');
        const chords = song.lines.flatMap((l) => (l.kind === 'lyrics' ? l.segments.filter((s) => s.chord !== undefined) : []));
        expect(chords.length).toBeGreaterThan(0);
    });
});
