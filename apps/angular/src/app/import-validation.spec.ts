import {
    analyzeFile,
    countByStatus,
    decodeBytes,
    fallbackTitleOf,
    type ImportItem,
    isSupportedFileName,
    MaxImportSource,
    normalizeSource,
    type RawFile,
    validateImport,
} from './import-validation';

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const file = (fileName: string, text: string): RawFile => ({fileName, bytes: utf8(text)});
const codes = (item: ImportItem): Array<string> => item.issues.map((i) => i.code);

const Song = '{title: Modrý kámen}\n{subtitle: Kapela Šumná}\n[Am]Jdu přes [G]louku\n[C]do rána';

describe('analyzeFile', () => {
    it('accepts a well-formed song as ok and selected by default', () => {
        const item = analyzeFile(3, file('kamen.pro', Song));
        expect(item).toMatchObject({
            id: 3,
            fileName: 'kamen.pro',
            title: 'Modrý kámen',
            subtitle: 'Kapela Šumná',
            source: Song,
            status: 'ok',
            issues: [],
            selectable: true,
            defaultSelected: true,
        });
    });

    it('accepts every supported extension, case-insensitively', () => {
        for (const ext of ['.pro', '.SPT', '.txt', '.cho', '.ChordPro']) {
            expect(analyzeFile(0, file(`a${ext}`, Song)).status).toBe('ok');
        }
    });

    it('strips a UTF-8 BOM and converts CRLF and CR to LF', () => {
        const text = '\uFEFF{title: Řeka}\r\n[D]vlny\r[A]břeh\r\n';
        const item = analyzeFile(0, file('reka.pro', text));
        expect(item.source).toBe('{title: Řeka}\n[D]vlny\n[A]břeh\n');
        expect(item.status).toBe('ok');
    });

    it('keeps the source byte for byte apart from the normalisations (trailing spaces, unknown directives)', () => {
        const text = '{title: Lán}\n{zoom: 1.5}\n{ipodid: 42}\n[E]strnisko  \n\n{custom}\n\tvíc\n';
        expect(analyzeFile(0, file('lan.pro', text)).source).toBe(text);
    });

    it('removes control characters except tab and newline and warns with the count', () => {
        const item = analyzeFile(0, file('x.pro', '{title: Vítr}\n[C]ho\u0010ra\u0001\tdál\n'));
        expect(item.source).toBe('{title: Vítr}\n[C]hora\tdál\n');
        expect(item.status).toBe('warning');
        expect(item.issues[0]).toMatchObject({
            code: 'control-chars',
            text: 'Odstraněny řídicí znaky (2)',
        });
        expect(item.defaultSelected).toBe(true);
    });

    it('falls back to Windows-1250 for invalid UTF-8 and warns', () => {
        // "Žluťoučký" in windows-1250
        const name = [0x8e, 0x6c, 0x75, 0x9d, 0x6f, 0x75, 0xe8, 0x6b, 0xfd];
        const bytes = new Uint8Array([...utf8('{title: '), ...name, ...utf8('}\n[C]la')]);
        const item = analyzeFile(0, {fileName: 'old.pro', bytes});
        expect(item.title).toBe('Žluťoučký');
        expect(item.status).toBe('warning');
        expect(item.issues.map((i) => i.text)).toEqual(['Kódování převedeno z Windows-1250']);
    });

    it('prepends the file-name title when the file has no title directive', () => {
        const item = analyzeFile(0, file('Večerní zpěv.pro', '[G]tichá [D]noc'));
        expect(item.title).toBe('Večerní zpěv');
        expect(item.source).toBe('{title: Večerní zpěv}\n[G]tichá [D]noc');
        expect(codes(item)).toEqual(['no-title']);
        expect(item.defaultSelected).toBe(true);
    });

    it('treats an empty title directive as missing', () => {
        const item = analyzeFile(0, file('Prázdný.pro', '{title:}\n[C]text'));
        expect(item.title).toBe('Prázdný');
        expect(codes(item)).toContain('no-title');
    });

    it('strips a trailing "conflicted copy" part from the fallback title and flags the noise', () => {
        const item = analyzeFile(0, file('Hvězda (Jan conflicted copy 2023-04-05).pro', 'text [C]x'));
        expect(item.title).toBe('Hvězda');
        expect(codes(item)).toEqual(['no-title', 'noise-name']);
        expect(item.defaultSelected).toBe(false);
        expect(item.selectable).toBe(true);
    });

    it.each(['Template písně.pro', 'TEMPLATE.pro', 'Copy (2) of Voda.pro'])(
        'flags %s as a possible noise copy and deselects it',
        (name) => {
            const item = analyzeFile(0, file(name, '{title: Voda}\n[C]kapka'));
            expect(codes(item)).toEqual(['noise-name']);
            expect(item.status).toBe('warning');
            expect(item.defaultSelected).toBe(false);
        },
    );

    it('does not flag a name that merely contains "copy" later', () => {
        expect(analyzeFile(0, file('Photocopy (blues).pro', '{title: B}\n[C]a')).status).toBe('ok');
    });

    it('warns about lyrics-only songs but keeps them selected', () => {
        const item = analyzeFile(0, file('a.pro', '{title: Šeptem}\nbez akordů\ndruhý řádek'));
        expect(codes(item)).toEqual(['no-chords']);
        expect(item.issues[0]?.text).toBe('Bez akordů');
        expect(item.defaultSelected).toBe(true);
    });

    it('accepts a source of exactly the maximum length', () => {
        const head = '{title: Dlouhá}\n';
        const text = `${head}[C]${'a'.repeat(MaxImportSource - head.length - 3)}`;
        expect(text.length).toBe(MaxImportSource);
        expect(analyzeFile(0, file('d.pro', text)).status).toBe('ok');
    });

    it('errors on unsupported extensions without needing bytes', () => {
        const item = analyzeFile(0, {fileName: 'seznam.png'});
        expect(item).toMatchObject({status: 'error', selectable: false, defaultSelected: false});
        expect(item.issues[0]?.text).toBe('Nepodporováno');
        expect(analyzeFile(1, file('noext', Song)).issues[0]?.code).toBe('unsupported');
    });

    it('errors on unreadable files, using the reader message', () => {
        const item = analyzeFile(0, {fileName: 'a.pro', readError: 'Soubor je příliš velký'});
        expect(item.status).toBe('error');
        expect(item.issues[0]).toMatchObject({code: 'unreadable', text: 'Soubor je příliš velký'});
        expect(analyzeFile(0, {fileName: 'a.pro'}).issues[0]?.text).toBe('Soubor se nepodařilo přečíst');
    });

    it('errors on empty and whitespace-only files', () => {
        expect(codes(analyzeFile(0, file('a.pro', '')))).toEqual(['empty']);
        expect(codes(analyzeFile(0, file('a.pro', '\uFEFF \r\n\t\n')))).toEqual(['empty']);
    });

    it('errors when the source exceeds the shared-library limit', () => {
        const item = analyzeFile(0, file('a.pro', `{title: Moc}\n[C]${'x'.repeat(MaxImportSource)}`));
        expect(item.status).toBe('error');
        expect(codes(item)).toEqual(['too-long']);
    });

    it('counts the prepended title directive towards the limit', () => {
        const body = `[C]${'x'.repeat(MaxImportSource - 3)}`;
        expect(codes(analyzeFile(0, file('ab.pro', body)))).toEqual(['too-long']);
    });

    it('errors when the title is longer than 200 characters', () => {
        const item = analyzeFile(0, file('a.pro', `{title: ${'T'.repeat(201)}}\n[C]a`));
        expect(codes(item)).toEqual(['title-too-long']);
        expect(analyzeFile(0, file('a.pro', `{title: ${'T'.repeat(200)}}\n[C]a`)).status).toBe('ok');
    });

    it('errors when the file name produces a title over 200 characters', () => {
        expect(codes(analyzeFile(0, file(`${'N'.repeat(201)}.pro`, '[C]a')))).toEqual(['title-too-long']);
    });

    it('errors when there is no song text, even if directives and chords are present', () => {
        expect(codes(analyzeFile(0, file('a.pro', '{title: Ticho}\n{c: Sloka}\n')))).toEqual(['no-lyrics']);
        expect(codes(analyzeFile(0, file('b.pro', '{title: Ticho}\n[C][G]\n  \n')))).toEqual(['no-lyrics']);
    });

    it('accepts a lone high byte as Windows-1250 with a warning, not as an error', () => {
        const bytes = new Uint8Array([...utf8('{title: A}\n[C]'), 0xe8, ...utf8('a')]);
        expect(analyzeFile(0, {fileName: 'a.pro', bytes}).status).toBe('warning');
    });
});

describe('validateImport duplicates', () => {
    const song = (title: string, body: string) => `{title: ${title}}\n${body}`;

    it('marks a song whose title exists in the library (case-insensitively) and deselects it', () => {
        const [item] = validateImport([file('a.pro', song('Pramen', '[C]voda'))], ['PRAMEN']);
        expect(codes(item as ImportItem)).toEqual(['exists']);
        expect((item as ImportItem).issues[0]?.text).toBe('Píseň se stejným názvem už existuje');
        expect(item).toMatchObject({status: 'warning', defaultSelected: false, selectable: true});
    });

    it('marks later exact duplicates in the batch as unselected, keeping the first selected', () => {
        const text = song('Zvon', '[C]bim [G]bam');
        const items = validateImport([file('1.pro', text), file('2.pro', text), file('3.pro', text)], []);
        expect(items.map((i) => i.defaultSelected)).toEqual([true, false, false]);
        expect(codes(items[0] as ImportItem)).toEqual([]);
        expect(items[1]?.issues[0]?.text).toBe('Přesný duplikát');
    });

    it('keeps both songs selected when the title matches but the content differs', () => {
        const items = validateImport([file('1.pro', song('Zvon', '[C]bim')), file('2.pro', song('zvon', '[D]bam'))], []);
        expect(items.map((i) => i.defaultSelected)).toEqual([true, true]);
        expect(items[1]?.issues[0]?.text).toBe('Stejný název, jiný obsah');
    });

    it('treats a title coming from the file name like any other title', () => {
        const items = validateImport([file('Pieseň.pro', '[C]a'), file('pieseň.pro', '[C]b')], []);
        expect(codes(items[1] as ImportItem)).toContain('same-title');
    });

    it('combines the library and batch duplicate warnings', () => {
        const items = validateImport([file('1.pro', song('Most', '[C]a')), file('2.pro', song('Most', '[C]a'))], ['Most']);
        expect(codes(items[1] as ImportItem)).toEqual(['exists', 'exact-duplicate']);
        expect(items.every((i) => !i.defaultSelected)).toBe(true);
    });

    it('ignores errors when looking for duplicates and leaves them untouched', () => {
        const items = validateImport([{fileName: 'Most.png'}, file('Most.pro', song('Most', '[C]a'))], []);
        expect(items[0]?.status).toBe('error');
        expect(codes(items[1] as ImportItem)).toEqual([]);
    });

    it('keeps ids equal to the position in the selection', () => {
        const items = validateImport([file('a.pro', Song), {fileName: 'b.png'}, file('c.pro', Song)], []);
        expect(items.map((i) => i.id)).toEqual([0, 1, 2]);
    });
});

describe('helpers', () => {
    it('counts items by status', () => {
        const items = validateImport([file('a.pro', Song), file('b.pro', '{title: B}\nbez akordů'), {fileName: 'c.png'}], []);
        expect(countByStatus(items)).toEqual({total: 3, ok: 1, warning: 1, error: 1});
    });

    it('derives the fallback title from the file name', () => {
        expect(fallbackTitleOf('Moje.písnička.pro')).toBe('Moje.písnička');
        expect(fallbackTitleOf('Pieseň (Petr conflicted copy 2024-01-31).spt')).toBe('Pieseň');
        expect(fallbackTitleOf('Plain (live).pro')).toBe('Plain (live)');
    });

    it('recognises supported extensions', () => {
        expect(isSupportedFileName('a.pro')).toBe(true);
        expect(isSupportedFileName('a.png')).toBe(false);
        expect(isSupportedFileName('.pro')).toBe(false);
    });

    it('decodes UTF-8 and reports recoding only for the fallback', () => {
        expect(decodeBytes(utf8('\uFEFFčau'))).toEqual({text: 'čau', recoded: false, failed: false});
        expect(decodeBytes(new Uint8Array([0xe8, 0x61]))).toEqual({
            text: 'ča',
            recoded: true,
            failed: false,
        });
    });

    it('normalises line endings and counts removed control characters', () => {
        expect(normalizeSource('a\r\nb\rc\u0000\u007F\n')).toEqual({
            source: 'a\nb\nc\n',
            removedControls: 2,
        });
    });
});
