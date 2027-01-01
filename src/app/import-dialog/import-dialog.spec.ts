import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {DemoSongs} from '../demo-songs';
import {Library} from '../library';
import {MemoryStorage} from '../memory-storage';
import {DraftStore} from '../shared/drafts';
import {FakeSharedStore} from '../shared/fake-store';
import {SharedSession} from '../shared/shared-session';
import {SongStorage} from '../storage';
import {ImportDialog} from './import-dialog';

const song = (title: string, body = '[C]řádek') => new File([`{title: ${title}}\n${body}`], `${title}.pro`);

function setup(files: Array<File>, opts: {shared?: boolean} = {}) {
    const storage = new MemoryStorage();
    TestBed.configureTestingModule({
        providers: [
            {provide: SongStorage, useValue: storage},
            {provide: DemoSongs, useValue: []},
        ],
    });
    const library = TestBed.inject(Library);
    const store = new FakeSharedStore();
    if (opts.shared) {
        store.docs.set('libraries/L/members/me', {role: 'editor', displayName: 'Já'});
        let n = 0;
        const session = new SharedSession({
            store,
            libraryId: 'L',
            initialName: 'Kapela',
            uid: 'me',
            displayName: 'Já',
            drafts: new DraftStore(localStorage),
            newId: () => `s${++n}`,
            ackTimeoutMs: 20,
            location: () => ({origin: 'https://x.test', base: '/'}),
        });
        session.start();
        library.useSession(session);
    }
    const fixture: ComponentFixture<ImportDialog> = TestBed.createComponent(ImportDialog);
    fixture.componentRef.setInput('files', files);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    const el = fixture.nativeElement as HTMLElement;
    return {fixture, library, store, storage, el, closed};
}

const text = (el: HTMLElement, sel: string) => el.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();
const button = (el: HTMLElement, label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label)) as HTMLButtonElement;
const rows = (el: HTMLElement) => [...el.querySelectorAll('li.row')];
const boxes = (el: HTMLElement) => [...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];

beforeEach(() => localStorage.clear());
afterEach(() => TestBed.resetTestingModule());

describe('ImportDialog', () => {
    it('shows the report, selects the suitable files by default and summarises counts', async () => {
        const {fixture, el} = setup([
            song('Alfa'),
            song('Beta', 'bez akordů'),
            new File(['x'], 'seznam.png'),
            new File(['{title: Gama}\n[C]a'], 'Template gama.pro'),
        ]);
        await fixture.whenStable();
        expect(text(el, '.summary')).toBe('Vybráno 2 z 4 souborů · 1 v pořádku · 2 s varováním · 1 chyb');
        expect(boxes(el).map((b) => b.checked)).toEqual([true, true, false, false]);
        expect(boxes(el).map((b) => b.disabled)).toEqual([false, false, true, false]);
        expect(text(el, 'li.row.error')).toContain('Nepodporováno');
        expect(button(el, 'Importovat vybrané').textContent?.trim()).toBe('Importovat vybrané (2)');
    });

    it('filters rows by status', async () => {
        const {fixture, el} = setup([song('Alfa'), song('Beta', 'bez akordů'), new File(['x'], 'a.png')]);
        await fixture.whenStable();
        button(el, 'Varování').click();
        await fixture.whenStable();
        expect(rows(el).map((r) => r.querySelector('.title')?.textContent)).toEqual(['Beta']);
        button(el, 'Chyby').click();
        await fixture.whenStable();
        expect(rows(el)).toHaveLength(1);
        button(el, 'Vše').click();
        await fixture.whenStable();
        expect(rows(el)).toHaveLength(3);
        expect(button(el, 'Vše').getAttribute('aria-pressed')).toBe('true');
    });

    it('toggles single rows, clears the selection and selects all suitable again', async () => {
        const {fixture, el} = setup([song('Alfa'), song('Beta'), new File(['x'], 'a.png')]);
        await fixture.whenStable();
        boxes(el)[0]?.click();
        await fixture.whenStable();
        expect(text(el, '.summary')).toContain('Vybráno 1 z 3');
        button(el, 'Zrušit výběr').click();
        await fixture.whenStable();
        expect(text(el, '.summary')).toContain('Vybráno 0 z 3');
        expect(button(el, 'Importovat vybrané').disabled).toBe(true);
        button(el, 'Označit vše vhodné').click();
        await fixture.whenStable();
        expect(text(el, '.summary')).toContain('Vybráno 2 z 3');
    });

    it('imports only the selected songs into the local library and shows the result', async () => {
        const {fixture, el, library, closed} = setup([song('Alfa'), song('Cyril'), song('Beta')]);
        await fixture.whenStable();
        boxes(el)[1]?.click();
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(text(el, '[role=status]')).toBe('Importováno 2, přeskočeno 0, chyby 0');
        expect(library.songs().map((s) => s.title)).toEqual(['Alfa', 'Beta']);
        button(el, 'Zavřít').click();
        expect(closed).toHaveBeenCalledTimes(1);
    });

    it('stores the normalised source with the file-name title', async () => {
        const {fixture, el, library} = setup([new File(['\uFEFF[C]dlouhá\r\nnoc'], 'Noc.spt')]);
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(library.songs()[0]).toMatchObject({
            title: 'Noc',
            source: '{title: Noc}\n[C]dlouhá\nnoc',
        });
        expect(library.selected()?.title).toBe('Noc');
    });

    it('marks songs that already exist in the target library and leaves them unselected', async () => {
        const {fixture, library, el} = setup([song('Alfa'), song('Beta')]);
        await library.addSong('{title: alfa}\n[C]x');
        await fixture.whenStable();
        expect(boxes(el).map((b) => b.checked)).toEqual([false, true]);
        expect(text(el, 'li.row')).toContain('Píseň se stejným názvem už existuje');
    });

    it('reports failures of single songs and keeps the others', async () => {
        const {fixture, el, library, storage} = setup([song('Dobra'), song('Zla')]);
        const put = storage.put.bind(storage);
        vi.spyOn(storage, 'put').mockImplementation((s, v) =>
            (v as {title?: string}).title === 'Zla' ? Promise.reject(new Error('plno')) : put(s, v),
        );
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(text(el, '[role=status]')).toBe('Importováno 1, přeskočeno 0, chyby 1');
        expect(text(el, '.failures')).toContain('Zla.pro');
        expect(library.songs().some((s) => s.title === 'Dobra')).toBe(true);
    });

    it('uploads to a shared library in chunks of 200 and reports a failing chunk', async () => {
        const files = Array.from({length: 450}, (_, i) => song(`Píseň č. ${i + 1000}`, `[C]t${i}`));
        const {fixture, el, store} = setup(files, {shared: true});
        await fixture.whenStable();
        const before = store.commits.length;
        const commit = store.commit.bind(store);
        let call = 0;
        vi.spyOn(store, 'commit').mockImplementation((ops) => (++call === 2 ? Promise.reject(new Error('quota')) : commit(ops)));
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(call).toBe(3);
        expect(store.commits.length - before).toBe(2);
        expect(text(el, '[role=status]')).toBe('Importováno 250, přeskočeno 0, chyby 200');
        expect(el.querySelectorAll('.failures li')).toHaveLength(200);
        expect(text(el, '.failures li')).toContain('Píseň č. 1200.pro');
        expect(text(el, '.failures li')).toContain('quota');
    });

    it('shows skipped songs that the shared library already holds', async () => {
        const {fixture, el, library} = setup([song('Alfa', '[C]x')], {shared: true});
        library.session()?.addSong('{title: Alfa}\n[C]x');
        await fixture.whenStable();
        // Same title is only a warning; the user may still import, and exact copies are skipped upstream.
        boxes(el)[0]?.click();
        await fixture.whenStable();
        expect(boxes(el)[0]?.checked).toBe(true);
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(text(el, '[role=status]')).toBe('Importováno 0, přeskočeno 1, chyby 0');
    });

    it('shows a summary with a permission message when the shared library rejects the upload', async () => {
        const {fixture, el, store} = setup([song('Alfa'), song('Beta')], {shared: true});
        await fixture.whenStable();
        store.rejectNext = {
            code: 'permission-denied',
            message: 'Missing or insufficient permissions.',
        };
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(text(el, '[role=status]')).toBe('Importováno 0, přeskočeno 0, chyby 2');
        expect(text(el, '.failures')).toContain('Nemáte oprávnění zapisovat');
    });

    it('always ends with a summary when the shared upload gets no answer (offline)', async () => {
        const {fixture, el, store, library} = setup([song('Alfa'), song('Beta')], {shared: true});
        await fixture.whenStable();
        store.offline = true;
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(text(el, '[role=status]')).toBe('Importováno 2, přeskočeno 0, chyby 0');
        expect(text(el, 'p.muted')).toContain('2 písní čeká na odeslání');
        expect(library.songs().map((s) => s.title)).toEqual(['Alfa', 'Beta']);
        store.goOnline();
    });

    it('ends with a summary even when saving throws unexpectedly', async () => {
        const {fixture, el, library} = setup([song('Alfa')]);
        await fixture.whenStable();
        vi.spyOn(library, 'importSongs').mockRejectedValue(new Error('boom'));
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(text(el, '[role=status]')).toBe('Importováno 0, přeskočeno 0, chyby 1');
        expect(text(el, '.failures')).toContain('boom');
    });

    it.each([{shared: false}, {shared: true}])(
        'makes imported songs visible by resetting the playlist and search (%o)',
        async ({shared}) => {
            const {fixture, el, library} = setup([song('Alfa'), song('Beta')], {shared});
            await library.createPlaylist('Prázdný');
            library.query.set('xyz');
            await fixture.whenStable();
            expect(library.activePlaylistId()).not.toBeNull();
            button(el, 'Importovat vybrané').click();
            await fixture.whenStable();
            expect(library.activePlaylistId()).toBeNull();
            expect(library.query()).toBe('');
            expect(library.visible().map((s) => s.title)).toEqual(['Alfa', 'Beta']);
        },
    );

    it('closes on Cancel and Escape', async () => {
        const {fixture, el, closed} = setup([song('Alfa')]);
        await fixture.whenStable();
        [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Zrušit')?.click();
        el.querySelector('.modal')?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        expect(closed).toHaveBeenCalledTimes(2);
    });
});

const lst = (name: string, ...entries: Array<string>) => new File([[name, ...entries].join('\r\n')], `${name}.lst`);
const plBoxes = (el: HTMLElement) => [...el.querySelectorAll<HTMLInputElement>('.playlists .plhead input[type=checkbox]')];
const plRows = (el: HTMLElement) => [...el.querySelectorAll('li.plrow')];
const expand = (el: HTMLElement, index: number) =>
    [...plRows(el)[index]!.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Položky'))!.click();
const entryRows = (el: HTMLElement, index: number) => [...plRows(el)[index]!.querySelectorAll('li.entry')];
const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('change', {bubbles: true}));
};

describe('ImportDialog playlists', () => {
    it('selects playlists with matches by default, skipping "all songs", empty and existing names', async () => {
        const {fixture, el, library} = setup([
            song('Alfa'),
            song('Beta'),
            lst('Nedělní', 'Alfa', 'Beta - Kytara 1', 'Neznámá věc'),
            lst('- Všechny skladby -', 'Alfa', 'Beta'),
            lst('Prázdný', 'Nic takového'),
            lst('Hotová', 'Alfa'),
        ]);
        await library.createPlaylist('hotová');
        await fixture.whenStable();
        expect(plBoxes(el).map((b) => b.checked)).toEqual([true, false, false, false]);
        expect(plRows(el)[0]?.querySelector('.plmeta')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
            'přesně 1 · přibližně 1 · návrhů 0 · nenalezeno 1',
        );
        expect(text(plRows(el)[3] as HTMLElement, '.plmeta')).toContain('Playlist se stejným názvem už existuje');
        expect(text(el, '.summary')).toContain('Playlisty 1 z 4');
        expect(button(el, 'Importovat vybrané').textContent?.trim()).toBe('Importovat vybrané (3)');
    });

    it('imports songs first, then playlists in file order, and summarises the result', async () => {
        const {fixture, el, library} = setup([
            song('Alfa'),
            song('Beta'),
            song('Gama'),
            lst('Večer', 'Gama', 'Alfa', 'Beta - Kytara 1', 'Neznámá věc', 'Alfa'),
        ]);
        const calls: Array<string> = [];
        const importSongs = library.importSongs.bind(library);
        vi.spyOn(library, 'importSongs').mockImplementation((...args) => {
            calls.push('songs');
            return importSongs(...args);
        });
        const create = library.createPlaylistWithSongs.bind(library);
        vi.spyOn(library, 'createPlaylistWithSongs').mockImplementation((...args) => {
            calls.push('playlist');
            return create(...args);
        });
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(calls).toEqual(['songs', 'playlist']);
        const ids = (title: string) => library.songs().find((s) => s.title === title)?.id;
        expect(library.playlists()).toMatchObject([{name: 'Večer', songIds: [ids('Gama'), ids('Alfa'), ids('Beta')]}]);
        const statuses = [...el.querySelectorAll('[role=status]')].map((s) => s.textContent?.replace(/\s+/g, ' ').trim());
        expect(statuses).toEqual(['Importováno 3, přeskočeno 0, chyby 0', 'Playlisty: vytvořeno 1, vynecháno 0; položek nenalezeno 1']);
        expect(text(el, '.outcomes')).toContain('Neznámá věc');
    });

    it('lets the user pick another song, accept a suggestion or skip an entry', async () => {
        const {fixture, el, library} = setup([
            song('Alfa'),
            song('Betlém'),
            song('Gama'),
            lst('Mix', 'Alfa', 'Betlémm', 'Nic', 'Další nic'),
        ]);
        await fixture.whenStable();
        expand(el, 0);
        await fixture.whenStable();
        const rowsOf = () => entryRows(el, 0);
        expect(rowsOf().map((r) => r.querySelector('.badge')?.textContent?.trim())).toEqual([
            'přesná shoda',
            'návrh',
            'nenalezeno',
            'nenalezeno',
        ]);
        const accept = [...rowsOf()[1]!.querySelectorAll('button')].find((b) => b.textContent?.includes('Přijmout: Betlém'))!;
        accept.click();
        await fixture.whenStable();
        type(rowsOf()[2]!.querySelector<HTMLInputElement>('input[list]')!, 'gama');
        await fixture.whenStable();
        [...rowsOf()[3]!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Přeskočit')!.click();
        await fixture.whenStable();
        expect(rowsOf().map((r) => r.querySelector('.badge')?.textContent?.trim())).toEqual([
            'přesná shoda',
            'ručně',
            'ručně',
            'přeskočeno',
        ]);
        expect(text(plRows(el)[0] as HTMLElement, '.plmeta')).toBe('přesně 3 · přibližně 0 · návrhů 0 · nenalezeno 1');
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        const ids = (title: string) => library.songs().find((s) => s.title === title)?.id;
        expect(library.playlists()[0]?.songIds).toEqual([ids('Alfa'), ids('Betlém'), ids('Gama')]);
    });

    it('ignores typed text that is not a song title', async () => {
        const {fixture, el} = setup([song('Alfa'), lst('Mix', 'Alfa', 'Nic')]);
        await fixture.whenStable();
        expand(el, 0);
        await fixture.whenStable();
        type(entryRows(el, 0)[1]!.querySelector<HTMLInputElement>('input[list]')!, 'neexistuje');
        await fixture.whenStable();
        expect(entryRows(el, 0)[1]?.querySelector('.badge')?.textContent?.trim()).toBe('nenalezeno');
    });

    it('uses the edited playlist name', async () => {
        const {fixture, el, library} = setup([song('Alfa'), lst('Starý název', 'Alfa')]);
        await fixture.whenStable();
        const name = plRows(el)[0]!.querySelector<HTMLInputElement>('input.plname')!;
        name.value = '  Nový název ';
        name.dispatchEvent(new Event('input', {bubbles: true}));
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(library.playlists().map((p) => p.name)).toEqual(['Nový název']);
    });

    it('drops entries of songs that are deselected for import', async () => {
        const {fixture, el} = setup([song('Alfa'), song('Beta'), lst('Mix', 'Alfa', 'Beta')]);
        await fixture.whenStable();
        boxes(el)[1]?.click();
        await fixture.whenStable();
        expect(text(plRows(el)[0] as HTMLElement, '.plmeta')).toBe('přesně 1 · přibližně 0 · návrhů 0 · nenalezeno 1');
    });

    it('with only playlists selected it matches the existing library by title', async () => {
        const {fixture, el, library} = setup([lst('Z knihovny', 'ALFA', 'Beta - Kytara 1', 'Cizí')]);
        const alfa = await library.addSong('{title: Alfa}\n[C]a');
        const beta = await library.addSong('{title: Beta}\n[C]b');
        await fixture.whenStable();
        expect(text(el, '.muted')).toBe('Soubory písní nejsou vybrané - párování podle názvu');
        expect(el.querySelector('ul[aria-label="Soubory k importu"]')).toBeNull();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(library.playlists()).toMatchObject([{name: 'Z knihovny', songIds: [alfa, beta]}]);
        expect(text(el, '[role=status]')).toBe('Playlisty: vytvořeno 1, vynecháno 0; položek nenalezeno 1');
    });

    it('skips a selected playlist without any song and counts it as left out', async () => {
        const {fixture, el, library} = setup([song('Alfa'), lst('Mix', 'Alfa'), lst('Nic', 'Nic')]);
        await fixture.whenStable();
        plBoxes(el)[1]?.click();
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        expect(library.playlists().map((p) => p.name)).toEqual(['Mix']);
        expect(text(el, '.outcomes')).toContain('Nic · Žádná píseň k přidání');
        expect([...el.querySelectorAll('[role=status]')].map((s) => s.textContent?.replace(/\s+/g, ' ').trim())).toContain(
            'Playlisty: vytvořeno 1, vynecháno 1; položek nenalezeno 0',
        );
    });

    it('shows a broken playlist file as an error that cannot be selected', async () => {
        const {fixture, el} = setup([new File(['  \n'], 'Prázdný.lst')]);
        await fixture.whenStable();
        expect(plBoxes(el)[0]?.disabled).toBe(true);
        expect(text(el, '.plrow')).toContain('Prázdný soubor');
        expect(button(el, 'Importovat vybrané').disabled).toBe(true);
    });

    it('creates the playlist in a shared library with the uploaded song ids', async () => {
        const {fixture, el, library, store} = setup([song('Alfa'), song('Beta'), lst('Sdílený', 'Beta', 'Alfa', 'Neznámá')], {
            shared: true,
        });
        await fixture.whenStable();
        button(el, 'Importovat vybrané').click();
        await fixture.whenStable();
        const id = (title: string) => library.songs().find((s) => s.title === title)?.id;
        const doc = [...store.docs.entries()].find(([path]) => path.includes('/playlists/'))?.[1];
        expect(doc).toMatchObject({
            name: 'Sdílený',
            songIds: [id('Beta'), id('Alfa')],
            version: 1,
            deleted: false,
        });
        expect(library.playlists()).toMatchObject([{name: 'Sdílený'}]);
    });
});
