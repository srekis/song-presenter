import {TestBed} from '@angular/core/testing';
import {AuthService} from './auth';
import {DemoSongs} from './demo-songs';
import {Library} from './library';
import {MemoryStorage} from './memory-storage';
import {AuthBackendFactory, type AuthUser} from './shared/auth-backend';
import {DraftStore} from './shared/drafts';
import {FakeAuthBackend} from './shared/fake-auth';
import {FakeSharedStore} from './shared/fake-store';
import {SharedStoreFactory} from './shared/shared-store';
import {DraftStoreToken, Sharing} from './sharing';
import {SongStorage} from './storage';

const Code = 'Q7mZk2LpXe9RtVb4NcHs8WaD';
const Pepa: AuthUser = {uid: 'pepa', displayName: 'Pepa Novák', photoURL: null};

const flush = async () => {
    for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r));
        TestBed.tick();
    }
};

function setup(prepare?: (store: FakeSharedStore) => void) {
    const store = new FakeSharedStore();
    const backend = new FakeAuthBackend();
    backend.signInUser = Pepa;
    prepare?.(store);
    TestBed.configureTestingModule({
        providers: [
            {provide: SongStorage, useValue: new MemoryStorage()},
            {provide: DemoSongs, useValue: []},
            {provide: SharedStoreFactory, useValue: () => Promise.resolve(store)},
            {provide: AuthBackendFactory, useValue: () => Promise.resolve(backend)},
            {provide: DraftStoreToken, useValue: new DraftStore(localStorage)},
        ],
    });
    const auth = TestBed.inject(AuthService);
    const sharing = TestBed.inject(Sharing);
    const library = TestBed.inject(Library);
    auth.start();
    sharing.init();
    return {store, backend, auth, sharing, library};
}

function seedLibrary(store: FakeSharedStore, id: string, name: string, role = 'editor') {
    store.docs.set(`libraries/${id}`, {name, ownerUid: 'boss'});
    store.docs.set(`libraries/${id}/members/pepa`, {role, displayName: 'Pepa Novák'});
    store.docs.set(`users/pepa/memberships/${id}`, {libraryId: id, name: 'Sdílená knihovna', role});
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    history.replaceState(null, '', '/');
});

describe('Sharing libraries', () => {
    it('stays local and loads no Firebase until the user signs in', async () => {
        const {auth, library, backend} = setup();
        await flush();
        expect(auth.user()).toBeNull();
        expect(auth.resolved()).toBe(true);
        expect(library.session()).toBeNull();
        expect(backend.signInCalls).toBe(0);
    });

    it('signs in, lists the memberships with names from the library documents', async () => {
        const {auth, sharing} = setup((store) => {
            seedLibrary(store, 'L2', 'Zpěváci');
            seedLibrary(store, 'L1', 'Kapela', 'owner');
        });
        await auth.signIn();
        await flush();
        expect(auth.user()?.displayName).toBe('Pepa Novák');
        expect(sharing.libraries().map((l) => [l.id, l.name, l.role])).toEqual([
            ['L1', 'Kapela', 'owner'],
            ['L2', 'Zpěváci', 'editor'],
        ]);
    });

    it('creates a shared library in one batch and switches to it', async () => {
        const {auth, sharing, library, store} = setup();
        await auth.signIn();
        await flush();
        await sharing.createLibrary('  Naše kapela ');
        await flush();
        const batch = store.commits.at(-1) ?? [];
        expect(batch.map((op) => op.path.replace(/L-[^/]+|[0-9a-f-]{36}/, 'ID'))).toEqual([
            'libraries/ID',
            'libraries/ID/members/pepa',
            'users/pepa/memberships/ID',
        ]);
        expect(library.session()?.name()).toBe('Naše kapela');
        expect(library.session()?.isOwner()).toBe(true);
        expect(localStorage.getItem('sp.activeLibrary')).toBe(library.session()?.libraryId);
    });

    it('shows shared songs instead of local ones and writes new songs to the shared library', async () => {
        const {auth, sharing, library, store} = setup((s) => seedLibrary(s, 'L1', 'Kapela'));
        await library.load();
        await library.addSong('{title: Moje lokalni}');
        await auth.signIn();
        await flush();
        expect(library.songs().map((s) => s.title)).toEqual(['Moje lokalni']);
        sharing.switchTo('L1');
        await flush();
        expect(library.songs()).toEqual([]);
        const id = await library.addSong('{title: Sdilena pisen}\n[C]x');
        expect(library.songs().map((s) => s.title)).toEqual(['Sdilena pisen']);
        expect(store.songDoc('L1', id)).toMatchObject({version: 1});
        sharing.switchTo(null);
        expect(library.songs().map((s) => s.title)).toEqual(['Moje lokalni']);
    });

    it('restores the chosen library after a reload once the sign-in is restored', async () => {
        localStorage.setItem('sp.activeLibrary', 'L1');
        localStorage.setItem('sp.signedIn', '1');
        const {backend, library} = setup((s) => seedLibrary(s, 'L1', 'Kapela'));
        expect(library.connecting()).toBe(true);
        expect(library.songs()).toEqual([]);
        await flush();
        backend.emit(Pepa);
        await flush();
        expect(library.session()?.libraryId).toBe('L1');
        expect(library.connecting()).toBe(false);
    });

    it('falls back to the local library when the remembered library is no longer a membership', async () => {
        localStorage.setItem('sp.activeLibrary', 'GONE');
        localStorage.setItem('sp.signedIn', '1');
        const {backend, library} = setup();
        backend.emit(null);
        await flush();
        backend.emit(Pepa);
        await flush();
        expect(library.session()).toBeNull();
        expect(library.connecting()).toBe(false);
    });

    it('leaves a library and returns to the local one', async () => {
        const {auth, sharing, library, store} = setup((s) => seedLibrary(s, 'L1', 'Kapela'));
        await auth.signIn();
        sharing.switchTo('L1');
        await flush();
        await sharing.leave();
        await flush();
        expect(store.docs.has('libraries/L1/members/pepa')).toBe(false);
        expect(store.docs.has('users/pepa/memberships/L1')).toBe(false);
        expect(library.session()).toBeNull();
        expect(sharing.activeId()).toBeNull();
    });

    it('uploads selected local songs into the shared library without duplicating', async () => {
        const {auth, sharing, library} = setup((s) => seedLibrary(s, 'L1', 'Kapela'));
        await library.load();
        const a = await library.addSong('{title: Alfa}\n[C]a');
        await library.addSong('{title: Beta}\n[C]b');
        await auth.signIn();
        sharing.switchTo('L1');
        await flush();
        expect(await sharing.uploadLocalSongs([a])).toEqual({uploaded: 1, skipped: 0});
        expect(await sharing.uploadLocalSongs([a])).toEqual({uploaded: 0, skipped: 1});
        await flush();
        expect(library.songs().map((s) => s.title)).toEqual(['Alfa']);
    });
});

describe('Sharing join flow', () => {
    const invite = (store: FakeSharedStore, expiresAt = Date.now() + 86_400_000) => {
        store.docs.set(`invites/${Code}`, {libraryId: 'L7', createdBy: 'boss', expiresAt});
        store.docs.set('libraries/L7', {name: 'Cizí kapela', ownerUid: 'boss'});
    };

    it('asks to sign in, then confirms and joins with one batch, switching to the library', async () => {
        history.replaceState(null, '', `/#/join/${Code}`);
        const {sharing, auth, store, library} = setup(invite);
        await flush();
        expect(sharing.join()?.phase).toBe('needs-signin');
        expect(sessionStorage.getItem('sp.joinCode')).toBe(Code);

        await auth.signIn();
        await flush();
        expect(sharing.join()).toMatchObject({phase: 'confirm', libraryId: 'L7'});

        await sharing.confirmJoin();
        await flush();
        const batch = store.commits.at(-1) ?? [];
        expect(batch.map((op) => op.path)).toEqual(['libraries/L7/members/pepa', 'users/pepa/memberships/L7']);
        expect(store.docs.get('libraries/L7/members/pepa')).toMatchObject({
            role: 'editor',
            inviteCode: Code,
        });
        expect(sharing.join()).toBeNull();
        expect(library.session()?.libraryId).toBe('L7');
        expect(location.hash).toBe('');
        expect(sessionStorage.getItem('sp.joinCode')).toBeNull();
    });

    it('resumes after a sign-in redirect using the code kept in sessionStorage', async () => {
        sessionStorage.setItem('sp.joinCode', Code);
        sessionStorage.setItem('sp.authRedirect', '1');
        const {sharing, backend} = setup(invite);
        await flush();
        backend.emit(Pepa);
        await flush();
        expect(sharing.join()?.phase).toBe('confirm');
    });

    it('reports an unknown invite', async () => {
        history.replaceState(null, '', `/#/join/${Code}`);
        const {sharing, auth} = setup();
        await auth.signIn();
        await flush();
        expect(sharing.join()).toMatchObject({
            phase: 'error',
            message: 'Pozvánka neexistuje nebo byla zrušena.',
        });
    });

    it('reports an expired invite', async () => {
        history.replaceState(null, '', `/#/join/${Code}`);
        const {sharing, auth} = setup((s) => invite(s, Date.now() - 1000));
        await auth.signIn();
        await flush();
        expect(sharing.join()).toMatchObject({phase: 'error', message: 'Pozvánka vypršela.'});
    });

    it('shows a clear message when the join batch is denied', async () => {
        history.replaceState(null, '', `/#/join/${Code}`);
        const {sharing, auth, store} = setup(invite);
        await auth.signIn();
        await flush();
        store.rejectNext = {code: 'permission-denied'};
        await sharing.confirmJoin();
        expect(sharing.join()).toMatchObject({
            phase: 'error',
            message: 'Připojení se nezdařilo: pozvánka je neplatná nebo vypršela.',
        });
    });

    it('does not join again when already a member, it just switches', async () => {
        history.replaceState(null, '', `/#/join/${Code}`);
        const {sharing, auth, store, library} = setup((s) => {
            invite(s);
            seedLibrary(s, 'L7', 'Cizí kapela');
        });
        await auth.signIn();
        await flush();
        expect(sharing.join()).toBeNull();
        expect(library.session()?.libraryId).toBe('L7');
        expect(store.commits).toEqual([]);
    });

    it('ignores hashes that are not valid invites', async () => {
        history.replaceState(null, '', '/#/join/short');
        const {sharing} = setup();
        await flush();
        expect(sharing.join()).toBeNull();
    });
});

describe('Sharing playlist links', () => {
    const seedPlaylists = (store: FakeSharedStore) => {
        seedLibrary(store, 'L4', 'Kapela');
        store.docs.set('libraries/L4/playlists/pl8', {name: 'Mše', songIds: ['s1'], version: 1, deleted: false});
        store.docs.set('libraries/L4/playlists/gone', {name: 'Smazaný', songIds: [], version: 2, deleted: true});
    };

    it('opens the library, selects the playlist, clears the search and the hash for a member', async () => {
        history.replaceState(null, '', '/#/playlist/L4/pl8');
        const {sharing, auth, library} = setup(seedPlaylists);
        library.query.set('hledat');
        await auth.signIn();
        await flush();
        expect(library.session()?.libraryId).toBe('L4');
        expect(library.activePlaylistId()).toBe('pl8');
        expect(library.query()).toBe('');
        expect(sharing.playlistOpen()).toBeNull();
        expect(location.hash).toBe('');
        expect(sessionStorage.getItem('sp.playlistLink')).toBeNull();
    });

    it('asks a signed-out user to sign in first and keeps the link for after the sign-in', async () => {
        history.replaceState(null, '', '/#/playlist/L4/pl8');
        const {sharing} = setup(seedPlaylists);
        await flush();
        expect(sharing.playlistOpen()).toMatchObject({phase: 'needs-signin', ref: {libraryId: 'L4', playlistId: 'pl8'}});
        expect(location.hash).toBe('');
        expect(sessionStorage.getItem('sp.playlistLink')).toContain('playlist/L4/pl8');
    });

    it('resumes after a sign-in redirect using the link kept in sessionStorage', async () => {
        sessionStorage.setItem('sp.playlistLink', '/#/playlist/L4/pl8');
        sessionStorage.setItem('sp.authRedirect', '1');
        const {library, backend} = setup(seedPlaylists);
        await flush();
        backend.emit(Pepa);
        await flush();
        expect(library.activePlaylistId()).toBe('pl8');
    });

    it('reports a library the user is not a member of without opening it', async () => {
        history.replaceState(null, '', '/#/playlist/L9/pl8');
        const {sharing, auth, library} = setup((s) => {
            seedPlaylists(s);
            s.docs.set('libraries/L9', {name: 'Cizí', ownerUid: 'boss'});
        });
        await auth.signIn();
        await flush();
        expect(sharing.playlistOpen()).toMatchObject({phase: 'error', message: expect.stringContaining('nemáte přístup')});
        expect(library.session()?.libraryId).not.toBe('L9');
        expect(library.activePlaylistId()).toBeNull();
    });

    it('reports a playlist that does not exist or was deleted', async () => {
        history.replaceState(null, '', '/#/playlist/L4/gone');
        const {sharing, auth, library} = setup(seedPlaylists);
        await auth.signIn();
        await flush();
        expect(sharing.playlistOpen()).toMatchObject({phase: 'error', message: 'Playlist už neexistuje nebo byl smazán.'});
        expect(library.activePlaylistId()).toBeNull();
    });

    it('reports an invalid link and clears it from the address', async () => {
        history.replaceState(null, '', '/#/playlist/L4/bad%20id');
        const {sharing} = setup(seedPlaylists);
        await flush();
        expect(sharing.playlistOpen()).toMatchObject({phase: 'error', message: 'Odkaz na playlist je neplatný.'});
        expect(location.hash).toBe('');
    });

    it('builds a share link only for playlists of a shared library while signed in', async () => {
        const {sharing, auth} = setup(seedPlaylists);
        await flush();
        expect(sharing.shareLink('pl8')).toBeNull();
        await auth.signIn();
        sharing.switchTo('L4');
        await flush();
        expect(sharing.shareLink('pl8')).toBe(`${location.origin}/#/playlist/L4/pl8`);
    });
});
