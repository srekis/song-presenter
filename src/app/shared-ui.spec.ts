import {TestBed} from '@angular/core/testing';
import {AuthService} from './auth';
import {ConflictDialog} from './conflict-dialog/conflict-dialog';
import {DemoSongs} from './demo-songs';
import {Library} from './library';
import {LibraryBar} from './library-bar/library-bar';
import {MemoryStorage} from './memory-storage';
import {AuthBackendFactory} from './shared/auth-backend';
import {DraftStore} from './shared/drafts';
import {FakeAuthBackend} from './shared/fake-auth';
import {FakeSharedStore} from './shared/fake-store';
import {SharedSession} from './shared/shared-session';
import {SharedStoreFactory} from './shared/shared-store';
import {DraftStoreToken, Sharing} from './sharing';
import {SongView} from './song-view/song-view';
import {SongStorage} from './storage';

const Lib = 'libZ';

function setup() {
    const store = new FakeSharedStore();
    const backend = new FakeAuthBackend();
    store.docs.set(`libraries/${Lib}/members/me`, {role: 'editor', displayName: 'Já'});
    store.docs.set(`libraries/${Lib}/members/ona`, {role: 'owner', displayName: 'Ona Nováková'});
    const drafts = new DraftStore(localStorage);
    TestBed.configureTestingModule({
        providers: [
            {provide: SongStorage, useValue: new MemoryStorage()},
            {provide: DemoSongs, useValue: []},
            {provide: SharedStoreFactory, useValue: () => Promise.resolve(store)},
            {provide: AuthBackendFactory, useValue: () => Promise.resolve(backend)},
            {provide: DraftStoreToken, useValue: drafts},
        ],
    });
    let n = 0;
    const session = new SharedSession({
        store,
        libraryId: Lib,
        initialName: 'Kapela',
        uid: 'me',
        displayName: 'Já',
        drafts,
        newId: () => `song${++n}`,
        location: () => ({origin: 'https://x.test', base: '/'}),
    });
    session.start();
    TestBed.inject(Library).useSession(session);
    return {store, backend, session, library: TestBed.inject(Library)};
}

const buttons = (el: HTMLElement) => [...el.querySelectorAll('button')];
const byText = (el: HTMLElement, text: string) => buttons(el).find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const byTitle = (el: HTMLElement, title: string) => buttons(el).find((b) => b.title === title) as HTMLButtonElement;

beforeEach(() => localStorage.clear());

describe('ConflictDialog', () => {
    async function conflicted() {
        const ctx = setup();
        const id = ctx.session.addSong('{title: Hymna}\n[C]puvodni');
        ctx.session.beginEdit(id);
        ctx.store.remoteEdit(Lib, id, '{title: Hymna}\n[G]jejich', 'ona');
        ctx.session.saveSong(id, '{title: Hymna}\n[C]moje');
        const fixture = TestBed.createComponent(ConflictDialog);
        fixture.componentRef.setInput('session', ctx.session);
        const resolved = vi.fn();
        fixture.componentInstance.resolved.subscribe(resolved);
        await fixture.whenStable();
        return {...ctx, id, fixture, el: fixture.nativeElement as HTMLElement, resolved};
    }

    it('shows the three actions and who changed the song', async () => {
        const {el} = await conflicted();
        expect(el.querySelector('h2')?.textContent).toContain('Hymna');
        expect(el.textContent).toContain('Ona Nováková');
        for (const label of ['Ponechat moji verzi', 'Vzít jejich verzi', 'Porovnat']) {
            expect(byText(el, label)).toBeTruthy();
        }
    });

    it('compares both texts line by line', async () => {
        const {el, fixture} = await conflicted();
        byText(el, 'Porovnat').click();
        await fixture.whenStable();
        const lines = [...el.querySelectorAll('.diff div')].map((d) => [d.className, d.textContent]);
        expect(lines).toEqual([
            ['same', '  {title: Hymna}'],
            ['del', '- [G]jejich'],
            ['add', '+ [C]moje'],
        ]);
    });

    it('keep mine writes my text as the next version and closes the dialog', async () => {
        const {el, fixture, store, id, resolved} = await conflicted();
        byText(el, 'Ponechat moji verzi').click();
        await fixture.whenStable();
        expect(store.songDoc(Lib, id)).toMatchObject({version: 3, source: '{title: Hymna}\n[C]moje'});
        expect(resolved).toHaveBeenCalledOnce();
        expect(el.querySelector('[role=dialog]')).toBeNull();
    });

    it('take theirs keeps the remote text and drops the dialog', async () => {
        const {el, fixture, store, id, resolved} = await conflicted();
        byText(el, 'Vzít jejich verzi').click();
        await fixture.whenStable();
        expect(store.songDoc(Lib, id)).toMatchObject({
            version: 2,
            source: '{title: Hymna}\n[G]jejich',
        });
        expect(resolved).toHaveBeenCalledOnce();
        expect(el.querySelector('[role=dialog]')).toBeNull();
    });
});

describe('LibraryBar', () => {
    it('offers only the local library and a sign-in hint without an account', async () => {
        const ctx = setup();
        ctx.library.useSession(null);
        const fixture = TestBed.createComponent(LibraryBar);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        const options = [...el.querySelectorAll('option')].map((o) => o.textContent?.trim());
        expect(options).toEqual(['Místní knihovna']);
        expect(el.textContent).toContain('vyžaduje přihlášení');
        expect(byText(el, 'Přihlásit se přes Google')).toBeTruthy();
        expect(byText(el, 'Sdílení')).toBeUndefined();
    });

    it('shows the account, the shared libraries and the sync state when signed in', async () => {
        const ctx = setup();
        ctx.store.docs.set('users/me/memberships/libZ', {
            libraryId: Lib,
            name: 'Kapela',
            role: 'editor',
        });
        ctx.store.docs.set(`libraries/${Lib}`, {name: 'Kapela'});
        TestBed.inject(AuthService).user.set({uid: 'me', displayName: 'Petr Test', photoURL: null});
        localStorage.setItem('sp.activeLibrary', Lib);
        TestBed.inject(Sharing);
        for (let i = 0; i < 3; i++) {
            await new Promise((r) => setTimeout(r));
            TestBed.tick();
        }
        const fixture = TestBed.createComponent(LibraryBar);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect([...el.querySelectorAll('option')].map((o) => o.textContent?.trim())).toEqual([
            'Místní knihovna',
            'Kapela',
            'Nová sdílená knihovna…',
        ]);
        expect((el.querySelector('select') as HTMLSelectElement).value).toBe(Lib);
        expect(el.textContent).toContain('Petr Test');
        expect(el.querySelector('.sync')?.textContent).toBe('Uloženo');
        expect(byText(el, 'Sdílení')).toBeTruthy();
    });
});

describe('SongView history in a shared library', () => {
    it('lists revisions newest first and restores one as a new version', async () => {
        const {session, store, library} = setup();
        const id = session.addSong('{title: Sloka}\n[C]jedna');
        session.beginEdit(id);
        session.saveSong(id, '{title: Sloka}\n[D]dve');
        session.endEdit(id);
        store.remoteEdit(Lib, id, '{title: Sloka}\n[E]tri', 'ona');
        const entry = library.songs()[0];
        const fixture = TestBed.createComponent(SongView);
        fixture.componentRef.setInput('song', entry);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        byTitle(el, 'Historie').click();
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r));
        await fixture.whenStable();
        const items = [...el.querySelectorAll('app-history-dialog li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
        expect(items.map((t) => t?.split(' · ').slice(0, 2).join(' · '))).toEqual([
            'verze 3 · Ona Nováková',
            'verze 2 · Já',
            'verze 1 · Já',
        ]);
        buttons(el)
            .find((b) => b.textContent?.trim().startsWith('verze 1'))
            ?.click();
        await fixture.whenStable();
        expect(el.querySelector('pre')?.textContent).toContain('[C]jedna');
        byText(el, 'Obnovit').click();
        await fixture.whenStable();
        expect(store.songDoc(Lib, id)).toMatchObject({
            version: 4,
            source: '{title: Sloka}\n[C]jedna',
        });
    });

    it('shows the per-song save indicator and confirms before a soft delete', async () => {
        const {session, store, library} = setup();
        const id = session.addSong('{title: Stopa}\n[C]x');
        const fixture = TestBed.createComponent(SongView);
        fixture.componentRef.setInput('song', library.songs()[0]);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.sync')?.textContent).toBe('Uloženo');
        store.goOffline();
        session.saveSong(id, '{title: Stopa}\n[C]y');
        await fixture.whenStable();
        expect(el.querySelector('.sync')?.textContent).toBe('Čeká na připojení');
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
        byTitle(el, 'Smazat').click();
        expect(confirmSpy.mock.calls[0]?.[0]).toContain('půjde obnovit z koše');
        expect(store.songDoc(Lib, id)).toMatchObject({deleted: true});
        confirmSpy.mockRestore();
    });
});
