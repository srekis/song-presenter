import {
    countResolved,
    type MatchCandidate,
    matchEntries,
    normalizeName,
    resolveEntries,
    similarity,
    strippedVariants,
} from './playlist-match';

const song = (key: string, title: string, fileBase?: string): MatchCandidate =>
    fileBase === undefined ? {key, title} : {key, title, fileBase};

describe('normalizeName', () => {
    it('drops diacritics and case and turns punctuation into single spaces', () => {
        expect(normalizeName('  ŽLUŤOUČKÝ/kůň_Ó - Ch.Tom,  X ')).toBe('zlutoucky kun o ch tom x');
    });
});

describe('strippedVariants', () => {
    it('removes trailing dash segments and a trailing parenthetical step by step', () => {
        expect(strippedVariants('A B - Kytara 1 - Tábor 2020')).toEqual(['A B - Kytara 1 - Tábor 2020', 'A B - Kytara 1', 'A B']);
        expect(strippedVariants('Gloria (verze 2)')).toEqual(['Gloria (verze 2)', 'Gloria']);
        expect(strippedVariants('Bez přípony')).toEqual(['Bez přípony']);
        expect(strippedVariants('Jedno-slovo')).toEqual(['Jedno-slovo']);
    });
});

describe('similarity', () => {
    it('ignores word order and punctuation noise only through normalised input', () => {
        expect(similarity('abc def', 'def abc')).toBe(1);
        expect(similarity('abcdefghij', 'abcdefghix')).toBeCloseTo(0.9);
        expect(similarity('abc', 'xyz')).toBe(0);
    });
});

describe('matchEntries', () => {
    const pool = [
        song('imp:0', 'Slavná noc', 'SLAVNÁ NOC - kytara'),
        song('lib:a', 'Hvězda Betléma'),
        song('imp:1', 'Anděl Páně', 'ANDĚL_PÁNĚ'),
        song('lib:b', 'Pastýři, vstávejte'),
    ];

    it('matches an exact file name from this import session first', () => {
        expect(matchEntries(['Slavná noc - kytara'], pool)).toEqual([{entry: 'Slavná noc - kytara', status: 'exact', key: 'imp:0'}]);
    });

    it('matches an exact title ignoring case and diacritics', () => {
        expect(matchEntries(['HVEZDA BETLEMA'], pool)[0]).toMatchObject({
            status: 'exact',
            key: 'lib:a',
        });
    });

    it('treats a slash like the underscore of a sanitised file name', () => {
        expect(matchEntries(['ANDĚL/PÁNĚ'], pool)[0]).toMatchObject({status: 'exact', key: 'imp:1'});
    });

    it('strips trailing suffixes for an approximate match', () => {
        const [a, b, c] = matchEntries(['Hvězda Betléma - Kytara 1', 'Anděl Páně - Verze 2 - Tábor 2020', 'Hvězda Betléma (živě)'], pool);
        expect(a).toMatchObject({status: 'approx', key: 'lib:a'});
        expect(b).toMatchObject({status: 'approx', key: 'imp:1'});
        expect(c).toMatchObject({status: 'approx', key: 'lib:a'});
    });

    it('prefers the session file name over a title of the same text', () => {
        const both = [song('lib:x', 'Kaleidoskop'), song('imp:9', 'Jiný název', 'Kaleidoskop')];
        expect(matchEntries(['Kaleidoskop'], both)[0]).toMatchObject({status: 'exact', key: 'imp:9'});
    });

    it('suggests a unique close title but does not use it', () => {
        const [m] = matchEntries(['Pastyri vstavejtee'], pool);
        expect(m).toEqual({entry: 'Pastyri vstavejtee', status: 'suggested', suggestion: 'lib:b'});
        expect(m?.key).toBeUndefined();
    });

    it('suggests despite a different word order', () => {
        expect(matchEntries(['Noc slavná'], pool)[0]).toMatchObject({
            status: 'suggested',
            suggestion: 'imp:0',
        });
    });

    it('lists songs tied at a tier as ambiguous and picks none', () => {
        const tied = [song('lib:1', 'Amen'), song('lib:2', 'AMEN'), song('lib:3', 'Alleluia')];
        expect(matchEntries(['Amen - Kytara'], tied)[0]).toEqual({
            entry: 'Amen - Kytara',
            status: 'ambiguous',
            tied: ['lib:1', 'lib:2'],
        });
    });

    it('reports ambiguity for equally close fuzzy candidates', () => {
        const near = [song('lib:1', 'Svatý Pane Bože'), song('lib:2', 'Svatý Pane Bůh')];
        const [m] = matchEntries(['Svatý Pane Boha'], near);
        expect(m?.status).toBe('ambiguous');
        expect(m?.key).toBeUndefined();
    });

    it('reports nothing found for an unrelated entry or an empty pool', () => {
        expect(matchEntries(['Zcela jiná věc'], pool)[0]).toEqual({
            entry: 'Zcela jiná věc',
            status: 'missing',
        });
        expect(matchEntries(['Cokoli'], [])[0]?.status).toBe('missing');
    });
});

describe('resolveEntries', () => {
    const matches = matchEntries(
        ['Hvězda Betléma', 'Pastyri vstaveite', 'Neznámá'],
        [song('lib:a', 'Hvězda Betléma'), song('lib:b', 'Pastýři, vstávejte')],
    );
    const all = () => true;

    it('uses exact matches and leaves suggestions and misses out', () => {
        const resolved = resolveEntries(matches, () => undefined, all);
        expect(resolved.map((r) => [r.status, r.key])).toEqual([
            ['exact', 'lib:a'],
            ['suggested', undefined],
            ['missing', undefined],
        ]);
        expect(countResolved(resolved)).toEqual({exact: 1, approx: 0, suggested: 1, missing: 1});
    });

    it('applies picks, accepted suggestions and skips', () => {
        const choices = new Map<number, string | null>([
            [0, null],
            [1, 'lib:b'],
            [2, 'lib:a'],
        ]);
        const resolved = resolveEntries(matches, (i) => choices.get(i), all);
        expect(resolved.map((r) => [r.status, r.key])).toEqual([
            ['skipped', undefined],
            ['manual', 'lib:b'],
            ['manual', 'lib:a'],
        ]);
        expect(countResolved(resolved)).toEqual({exact: 2, approx: 0, suggested: 0, missing: 1});
    });

    it('ignores a choice of a song that is no longer available', () => {
        const resolved = resolveEntries(
            matches,
            () => 'lib:gone',
            (k) => k !== 'lib:gone',
        );
        expect(resolved[0]).toMatchObject({status: 'exact', key: 'lib:a'});
        expect(resolved[2]?.status).toBe('missing');
    });
});
