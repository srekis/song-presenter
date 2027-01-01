import {TestBed} from '@angular/core/testing';
import {DemoSongs} from './demo-songs';
import {Library} from './library';
import {MemoryStorage} from './memory-storage';
import type {Playlist, SongEntry, StoredSong} from './models';
import {SongStorage} from './storage';

const Demos: Array<SongEntry> = [
    {id: 'demo:x', title: 'Demo X', source: '[C]x', demo: true},
    {id: 'demo:y', title: 'Demo Y', source: '[G]y', demo: true},
];

function setup(): {storage: MemoryStorage; create: () => Promise<Library>} {
    const storage = new MemoryStorage();
    TestBed.configureTestingModule({
        providers: [
            {provide: SongStorage, useValue: storage},
            {provide: DemoSongs, useValue: Demos},
        ],
    });
    return {
        storage,
        create: async () => {
            const library = TestBed.inject(Library);
            await library.load();
            return library;
        },
    };
}

describe('Library persistence', () => {
    it('stores a new song, deriving its title from the source, and shows it after reload', async () => {
        const {storage, create} = setup();
        const library = await create();
        const source = '{title: Pisnicka}\n{subtitle: Autor Q}\n[D]la';
        const id = await library.addSong(source);
        expect(storage.data.songs.get(id)).toMatchObject({title: 'Pisnicka', source});
        expect(library.songs().map((s) => s.title)).toEqual(['Demo X', 'Demo Y', 'Pisnicka']);
        expect(library.songs().at(-1)?.subtitle).toBe('Autor Q');

        TestBed.resetTestingModule();
        const again = setup();
        for (const [k, v] of storage.data.songs) {
            again.storage.data.songs.set(k, v);
        }
        expect((await again.create()).songs().at(-1)?.title).toBe('Pisnicka');
    });

    it('creates a new song from the template with its title', async () => {
        const {create} = setup();
        const library = await create();
        const id = await library.addSong();
        expect(library.songs().find((s) => s.id === id)).toMatchObject({
            title: 'Nová píseň',
            source: '{title: Nová píseň}\n\n{c:Sloka}\n',
        });
    });

    it('keeps songs sorted by title using Czech collation', async () => {
        const {create} = setup();
        const library = await create();
        await library.addSong('{title: Čáp}');
        await library.addSong('{title: Cena}');
        await library.addSong('{title: Zebra}');
        expect(library.songs().map((s) => s.title)).toEqual(['Cena', 'Čáp', 'Demo X', 'Demo Y', 'Zebra']);
    });

    it('re-derives the title from the source on every save, including a changed {title:}', async () => {
        const {storage, create} = setup();
        const library = await create();
        const id = await library.addSong('{title: Stary nazev}\n[C]a');
        await library.saveSong(id, '{title: Novy nazev}\n{subtitle: Kapela 7}\n[C]a');
        expect(library.songs().find((s) => s.id === id)).toMatchObject({
            title: 'Novy nazev',
            subtitle: 'Kapela 7',
        });
        expect(storage.data.songs.get(id)).toMatchObject({title: 'Novy nazev'});
    });

    it('saves edits of a demo song as an override and restores it later', async () => {
        const {storage, create} = setup();
        const library = await create();
        await library.saveSong('demo:y', '{title: Y2}\n[A]new');
        expect(library.songs().find((s) => s.id === 'demo:y')).toMatchObject({
            title: 'Y2',
            source: '{title: Y2}\n[A]new',
            demo: true,
        });
        expect(library.hasHiddenDemos()).toBe(true);

        await library.restoreDemos();
        expect(library.songs()[1]?.title).toBe('Demo Y');
        expect(storage.data.songs.size).toBe(0);
    });

    it('hides a deleted demo song and removes it from playlists', async () => {
        const {storage, create} = setup();
        const library = await create();
        await library.createPlaylist('Set');
        const playlistId = library.playlists()[0]?.id as string;
        await library.addToPlaylist(playlistId, 'demo:x');
        await library.deleteSong('demo:x');
        expect(library.songs().map((s) => s.id)).toEqual(['demo:y']);
        expect(storage.data.songs.get('demo:x')).toMatchObject({hidden: true});
        expect(library.playlists()[0]?.songIds).toEqual([]);
    });

    it('deletes a user song from storage and clears the selection', async () => {
        const {storage, create} = setup();
        const library = await create();
        const id = await library.addSong();
        library.select(id);
        await library.deleteSong(id);
        expect(storage.data.songs.has(id)).toBe(false);
        expect(library.selected()).toBeUndefined();
    });

    it('imports songs, taking the title from {title:} or else the given file-name title', async () => {
        const {create} = setup();
        const library = await create();
        const result = await library.importSongs([
            {fileName: 'first.spt', title: 'first', source: '[E]one'},
            {fileName: 'Second.SPT', title: 'Druha pisen', source: '{title: Druha pisen}\n[A]two'},
        ]);
        expect(result).toMatchObject({imported: 2, skipped: 0, failures: []});
        expect(
            library
                .songs()
                .slice(2)
                .map((s) => s.title),
        ).toEqual(['Druha pisen', 'first']);
    });

    it('reports progress and the last stored id', async () => {
        const {create} = setup();
        const library = await create();
        const progress: Array<string> = [];
        const result = await library.importSongs(
            [
                {fileName: 'a.pro', title: 'A', source: '{title: A}\n[C]a'},
                {fileName: 'b.pro', title: 'B', source: '{title: B}\n[C]b'},
            ],
            (done, total) => progress.push(`${done}/${total}`),
        );
        expect(progress).toEqual(['1/2', '2/2']);
        expect(library.songs().find((s) => s.id === result.lastId)?.title).toBe('B');
    });

    it('returns the stored id of every imported song in input order', async () => {
        const {create} = setup();
        const library = await create();
        const result = await library.importSongs([
            {fileName: 'k.pro', title: 'K', source: '{title: K}\n[C]k'},
            {fileName: 'l.pro', title: 'L', source: '{title: L}\n[C]l'},
        ]);
        expect(result.ids.map((id) => library.songs().find((s) => s.id === id)?.title)).toEqual(['K', 'L']);
    });

    it('creates a playlist with songs without activating it', async () => {
        const {storage, create} = setup();
        const library = await create();
        const a = await library.addSong('{title: A}\n[C]a');
        const b = await library.addSong('{title: B}\n[C]b');
        const id = await library.createPlaylistWithSongs('  Sada  ', [b, a]);
        expect(library.playlists()).toEqual([{id, name: 'Sada', songIds: [b, a]}]);
        expect(storage.data.playlists.has(id as string)).toBe(true);
        expect(library.activePlaylistId()).toBeNull();
        expect(await library.createPlaylistWithSongs('  ', [a])).toBeNull();
    });

    it('keeps importing after one song fails to be stored', async () => {
        const {storage, create} = setup();
        const library = await create();
        const put = storage.put.bind(storage);
        vi.spyOn(storage, 'put').mockImplementation((store, value) =>
            (value as StoredSong).title === 'Zla' ? Promise.reject(new Error('disk')) : put(store, value),
        );
        const result = await library.importSongs([
            {fileName: 'zla.pro', title: 'Zla', source: '{title: Zla}\n[C]x'},
            {fileName: 'dobra.pro', title: 'Dobra', source: '{title: Dobra}\n[C]y'},
        ]);
        expect(result.imported).toBe(1);
        expect(result.failures).toEqual([{fileName: 'zla.pro', message: 'disk'}]);
    });

    it('keeps the file-name title of an imported song after reload', async () => {
        const {storage, create} = setup();
        await (await create()).importSongs([{fileName: 'bez-titulku.spt', title: 'bez-titulku', source: '[E]one'}]);
        TestBed.resetTestingModule();
        const again = setup();
        for (const [k, v] of storage.data.songs) {
            again.storage.data.songs.set(k, v);
        }
        expect((await again.create()).songs()[0]?.title).toBe('bez-titulku');
    });

    it('falls back to a default title when the source has none', async () => {
        const {create} = setup();
        const library = await create();
        const id = await library.addSong('[C]x');
        await library.saveSong(id, '{title:   }\n[C]x');
        expect(library.songs().find((s) => s.id === id)?.title).toBe('Bez názvu');
    });
});

describe('Library playlists', () => {
    it('persists playlist creation, ordering, and filters the list in playlist order', async () => {
        const {storage, create} = setup();
        const library = await create();
        await library.createPlaylist('  Mass ');
        const playlist = library.activePlaylist() as Playlist;
        expect(playlist.name).toBe('Mass');
        await library.addToPlaylist(playlist.id, 'demo:x');
        await library.addToPlaylist(playlist.id, 'demo:y');
        await library.moveInPlaylist(playlist.id, 'demo:y', -1);
        expect(library.visible().map((s) => s.id)).toEqual(['demo:y', 'demo:x']);
        expect((storage.data.playlists.get(playlist.id) as Playlist).songIds).toEqual(['demo:y', 'demo:x']);
        library.query.set('x');
        expect(library.visible().map((s) => s.id)).toEqual(['demo:x']);
    });

    it('appends only missing songs in the given order when adding several to a playlist', async () => {
        const {storage, create} = setup();
        const library = await create();
        const extra = await library.addSong('{title: Extra}\n[A]e');
        const id = (await library.createPlaylistWithSongs('Set', ['demo:y'])) as string;
        await library.addSongsToPlaylist(id, [extra, 'demo:y', 'demo:x']);
        expect((storage.data.playlists.get(id) as Playlist).songIds).toEqual(['demo:y', extra, 'demo:x']);
    });

    it('edits a playlist keeping manual order, removing unticked and appending new songs', async () => {
        const {storage, create} = setup();
        const library = await create();
        const extra = await library.addSong('{title: Extra}\n[A]e');
        const id = (await library.createPlaylistWithSongs('Old', ['demo:y', 'demo:x'])) as string;
        await library.editPlaylist(id, 'Newer', [extra, 'demo:y']);
        expect(storage.data.playlists.get(id)).toEqual({id, name: 'Newer', songIds: ['demo:y', extra]});
    });

    it('ignores edits of an unknown playlist', async () => {
        const {storage, create} = setup();
        const library = await create();
        await library.editPlaylist('nope', 'X', ['demo:x']);
        await library.addSongsToPlaylist('nope', ['demo:x']);
        expect(storage.data.playlists.size).toBe(0);
    });

    it('renames and deletes a playlist, resetting the active filter', async () => {
        const {storage, create} = setup();
        const library = await create();
        await library.createPlaylist('Old');
        const id = library.playlists()[0]?.id as string;
        await library.renamePlaylist(id, 'New');
        expect(library.activePlaylist()?.name).toBe('New');
        await library.deletePlaylist(id);
        expect(library.activePlaylistId()).toBeNull();
        expect(storage.data.playlists.size).toBe(0);
    });

    it('ignores blank playlist names and operations on unknown playlists', async () => {
        const {storage, create} = setup();
        const library = await create();
        await library.createPlaylist('   ');
        await library.addToPlaylist('nope', 'demo:x');
        expect(library.playlists()).toEqual([]);
        expect(storage.data.playlists.size).toBe(0);
    });

    it('loads persisted playlists and songs on startup', async () => {
        const {storage, create} = setup();
        const song: StoredSong = {id: 'u7', title: 'Seven', source: '{title: Seven}\n[C]7'};
        storage.data.songs.set(song.id, song);
        storage.data.playlists.set('p', {id: 'p', name: 'Zed', songIds: ['u7']} as Playlist);
        storage.data.playlists.set('q', {id: 'q', name: 'Alpha', songIds: []} as Playlist);
        const library = await create();
        expect(library.playlists().map((p) => p.name)).toEqual(['Alpha', 'Zed']);
        expect(library.songs().find((x) => x.id === 'u7')?.title).toBe('Seven');
        expect(library.loaded()).toBe(true);
    });
});

describe('Library first selection', () => {
    it('selects the first song once after loading and respects a later deselection', async () => {
        const {create} = setup();
        const library = await create();
        TestBed.tick();
        expect(library.selectedId()).toBe('demo:x');
        library.select(null);
        TestBed.tick();
        expect(library.selectedId()).toBeNull();
    });
});
