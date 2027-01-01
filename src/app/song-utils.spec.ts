import type {Playlist, SongEntry, StoredSong} from './models';
import {describeSong, exportFileName, mergeSongs, normalize, toEntry, visibleSongs} from './song-utils';

const demos: Array<SongEntry> = [
    {id: 'demo:b', title: 'Skákal pes', subtitle: 'Lidová píseň', source: '[C]b', demo: true},
    {id: 'demo:a', title: 'Noční píseň', source: '[Em]a', demo: true},
];
const mine: SongEntry = {
    id: 'u1',
    title: 'Moje',
    subtitle: 'Kapela Žlutá',
    source: '[G]m',
    demo: false,
};

describe('describeSong', () => {
    it('takes title and subtitle from the directives', () => {
        expect(describeSong('{title: Pět let}\n{st: Skupina 5}\n[C]x', 'fb')).toEqual({
            title: 'Pět let',
            subtitle: 'Skupina 5',
        });
    });

    it('falls back to the given title, then to a default', () => {
        expect(describeSong('[C]x', 'soubor').title).toBe('soubor');
        expect(describeSong('[C]x').title).toBe('Bez názvu');
    });
});

describe('mergeSongs', () => {
    it('derives title and subtitle from sources and sorts by title', () => {
        const stored: Array<StoredSong> = [{id: 'u1', title: 'x', source: '{title: Ahoj}\n{subtitle: Pozdrav}\n[G]m'}];
        expect(mergeSongs(demos, stored).map((s) => [s.id, s.title, s.subtitle])).toEqual([
            ['u1', 'Ahoj', 'Pozdrav'],
            ['demo:a', 'Noční píseň', undefined],
            ['demo:b', 'Skákal pes', 'Lidová píseň'],
        ]);
    });

    it('lets a stored record override a demo, re-deriving its title', () => {
        const merged = mergeSongs(demos, [{id: 'demo:b', title: 'cache', source: '{title: Pes 2}\n[D]x'}]);
        expect(merged.find((s) => s.id === 'demo:b')).toEqual({
            id: 'demo:b',
            title: 'Pes 2',
            subtitle: undefined,
            source: '{title: Pes 2}\n[D]x',
            demo: true,
        });
    });

    it('uses the cached title when the source has no {title:}', () => {
        expect(mergeSongs([], [{id: 'u2', title: 'soubor', source: '[C]x'}])[0]?.title).toBe('soubor');
    });

    it('omits hidden demos and hidden user records', () => {
        const merged = mergeSongs(demos, [
            {id: 'demo:a', title: '', source: '', hidden: true},
            {id: 'u9', title: '', source: '', hidden: true},
        ]);
        expect(merged.map((s) => s.id)).toEqual(['demo:b']);
    });
});

describe('visibleSongs', () => {
    const songs = [...demos, mine];

    it('filters by title ignoring case and diacritics', () => {
        expect(visibleSongs(songs, undefined, 'NOCNI').map((s) => s.id)).toEqual(['demo:a']);
    });

    it('also matches the subtitle, ignoring case and diacritics', () => {
        expect(visibleSongs(songs, undefined, 'zluta').map((s) => s.id)).toEqual(['u1']);
        expect(visibleSongs(songs, undefined, 'LIDOVA').map((s) => s.id)).toEqual(['demo:b']);
    });

    it('returns playlist songs in playlist order and skips missing ones', () => {
        const playlist: Playlist = {id: 'p', name: 'P', songIds: ['u1', 'gone', 'demo:a']};
        expect(visibleSongs(songs, playlist, '').map((s) => s.id)).toEqual(['u1', 'demo:a']);
    });

    it('applies the search inside a playlist', () => {
        const playlist: Playlist = {id: 'p', name: 'P', songIds: ['u1', 'demo:a']};
        expect(visibleSongs(songs, playlist, 'moj').map((s) => s.id)).toEqual(['u1']);
    });

    it('also finds text inside the song, ignoring chords, case and diacritics', () => {
        const withText: SongEntry = {
            id: 'w',
            title: 'Bez shody',
            source: '{title: Bez shody}\n{c:V1}\nZpí[Am]vej si [G]sluníčko\n',
            demo: false,
        };
        const all = [...songs, withText];
        expect(visibleSongs(all, undefined, 'SLUNICKO').map((s) => s.id)).toEqual(['w']);
        expect(visibleSongs(all, undefined, 'zpivej si').map((s) => s.id)).toEqual(['w']);
        expect(visibleSongs(all, undefined, 'am')).toEqual([]);
        expect(visibleSongs(all, undefined, 'title')).toEqual([]);
    });

    it('returns nothing when the query matches no title, subtitle or text', () => {
        expect(visibleSongs(songs, undefined, 'xyz')).toEqual([]);
    });
});

describe('toEntry', () => {
    it('builds an entry from source', () => {
        expect(toEntry('i', '{t: Čtyři}', false)).toMatchObject({
            id: 'i',
            title: 'Čtyři',
            demo: false,
        });
    });
});

describe('exportFileName', () => {
    it('slugifies the title without diacritics', () => {
        expect(exportFileName('Když jsem šel od Prahy k Brnu!')).toBe('kdyz-jsem-sel-od-prahy-k-brnu.spt');
    });

    it('falls back to "pisen" when nothing is left of the title', () => {
        expect(exportFileName('?!…')).toBe('pisen.spt');
    });
});

describe('normalize', () => {
    it('strips diacritics and lowercases', () => {
        expect(normalize('Žluťoučký Kůň')).toBe('zlutoucky kun');
    });
});
