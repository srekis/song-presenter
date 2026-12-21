import {isAllSongsList, MaxPlaylistEntries, MaxPlaylistName, parsePlaylistFile} from './playlist-import';

const enc = (text: string) => new TextEncoder().encode(text);
const file = (text: string | Uint8Array, fileName = 'Mše.lst') => ({
    fileName,
    bytes: typeof text === 'string' ? enc(text) : text,
});

describe('parsePlaylistFile', () => {
    it('takes the first line as the name and the other lines as entries', () => {
        const p = parsePlaylistFile(3, file('Nedělní mše\nGloria - Kytara 1\nSanctus\n'));
        expect(p).toMatchObject({
            id: 3,
            name: 'Nedělní mše',
            entries: ['Gloria - Kytara 1', 'Sanctus'],
            duplicates: 0,
            warnings: [],
        });
        expect(p.error).toBeUndefined();
    });

    it('handles a BOM, CRLF, blank lines and surrounding spaces', () => {
        const p = parsePlaylistFile(0, file('\uFEFF  Večer  \r\n\r\n  Alfa   Beta \r\n\r\nGama\r\n'));
        expect(p.name).toBe('Večer');
        expect(p.entries).toEqual(['Alfa Beta', 'Gama']);
    });

    it('falls back to Windows-1250 and warns about it', () => {
        // "Příliš žluťoučký" in cp1250
        const bytes = new Uint8Array([0x50, 0xf8, 0xed, 0x6c, 0x69, 0x9a, 0x0a, 0x9e, 0x6c, 0x75, 0x9d]);
        const p = parsePlaylistFile(0, file(bytes));
        expect(p.name).toBe('Příliš');
        expect(p.entries).toEqual(['žluť']);
        expect(p.warnings).toEqual(['Kódování převedeno z Windows-1250']);
    });

    it('drops repeated entries keeping the first and reports their count', () => {
        const p = parsePlaylistFile(0, file('L\nA\nB\nA\nC\nB\nA'));
        expect(p.entries).toEqual(['A', 'B', 'C']);
        expect(p.duplicates).toBe(3);
        expect(p.warnings).toEqual(['Odstraněno duplicitních položek: 3']);
    });

    it('accepts a list without entries', () => {
        const p = parsePlaylistFile(0, file('Jen název'));
        expect(p.entries).toEqual([]);
        expect(p.error).toBeUndefined();
    });

    it('accepts exactly the entry limit', () => {
        const lines = Array.from({length: MaxPlaylistEntries}, (_, i) => `Píseň ${i * 3 + 1}`);
        expect(parsePlaylistFile(0, file(['L', ...lines].join('\n'))).error).toBeUndefined();
    });

    it('truncates a long name with a warning', () => {
        const p = parsePlaylistFile(0, file(`${'N'.repeat(130)}\nA`));
        expect(p.name).toHaveLength(MaxPlaylistName);
        expect(p.warnings).toEqual(['Název zkrácen na 100 znaků']);
    });

    it('fails an empty file, too many entries and unreadable files', () => {
        expect(parsePlaylistFile(0, file(' \r\n \n')).error).toBe('Prázdný soubor');
        const lines = Array.from({length: MaxPlaylistEntries + 1}, (_, i) => `Píseň ${i * 7 + 2}`);
        expect(parsePlaylistFile(0, file(['L', ...lines].join('\n'))).error).toBe('Playlist má víc než 500 položek');
        expect(parsePlaylistFile(0, {fileName: 'a.lst', readError: 'denied'}).error).toBe('denied');
        expect(parsePlaylistFile(0, {fileName: 'a.lst'}).error).toBe('Soubor se nepodařilo přečíst');
    });

    it('uses the file name when it cannot read a name', () => {
        expect(parsePlaylistFile(0, {fileName: 'Podzim 2024.lst'}).name).toBe('Podzim 2024');
    });
});

describe('isAllSongsList', () => {
    it('recognises the all songs pseudo list', () => {
        expect(isAllSongsList('- Všechny skladby -')).toBe(true);
        expect(isAllSongsList('Vsechny skladby')).toBe(true);
        expect(isAllSongsList('Všechny skladby z tábora')).toBe(false);
    });
});
