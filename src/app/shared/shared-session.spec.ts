import {TestBed} from '@angular/core/testing';
import {DraftStore, type KeyValueStorage} from './drafts';
import {FakeSharedStore} from './fake-store';
import {SharedSession} from './shared-session';

const Lib = 'libA';

class MapStorage implements KeyValueStorage {
    public readonly map = new Map<string, string>();
    public get length(): number {
        return this.map.size;
    }
    public getItem(key: string): string | null {
        return this.map.get(key) ?? null;
    }
    public setItem(key: string, value: string): void {
        this.map.set(key, value);
    }
    public removeItem(key: string): void {
        this.map.delete(key);
    }
    public key(index: number): string | null {
        return [...this.map.keys()][index] ?? null;
    }
}

let counter = 0;
function setup(prepare?: (store: FakeSharedStore) => void) {
    const store = new FakeSharedStore();
    const storage = new MapStorage();
    const drafts = new DraftStore(storage);
    store.docs.set(`libraries/${Lib}`, {name: 'Kapela'});
    store.docs.set(`libraries/${Lib}/members/me`, {role: 'owner', displayName: 'Já'});
    store.docs.set(`libraries/${Lib}/members/other`, {role: 'editor', displayName: 'Ona'});
    prepare?.(store);
    const make = (uid = 'me') => {
        const session = new SharedSession({
            store,
            libraryId: Lib,
            initialName: 'Kapela',
            uid,
            displayName: 'Já',
            drafts,
            newId: () => `id${++counter}`,
            location: () => ({origin: 'https://x.test', base: '/app/'}),
            now: () => 1_000,
            ackTimeoutMs: 20,
        });
        session.start();
        return session;
    };
    return {store, storage, drafts, make, session: make()};
}

/** Creates a song through the session and waits for the fake store to deliver it. */
function seed(s: ReturnType<typeof setup>, source = '{title: Ave}\n[C]ahoj'): string {
    return s.session.addSong(source);
}

const flush = () => new Promise((r) => setTimeout(r));

describe('SharedSession songs', () => {
    it('creates a song as version 1 and lists it', () => {
        const s = setup();
        const id = seed(s, '{title: Zora}\n{subtitle: Pepa}\n[G]x');
        expect(s.session.entries().map((e) => [e.id, e.title, e.subtitle])).toEqual([[id, 'Zora', 'Pepa']]);
        expect(s.store.songDoc(Lib, id)).toMatchObject({version: 1, deleted: false, updatedBy: 'me'});
        expect(s.session.name()).toBe('Kapela');
        expect(s.session.role()).toBe('owner');
    });

    it('saves on top of the base version and records a revision, clearing the draft', async () => {
        const s = setup();
        const id = seed(s);
        s.session.beginEdit(id);
        s.session.setDraft(id, '{title: Ave}\n[D]nove');
        expect(s.drafts.load(Lib, id)).toMatchObject({
            source: '{title: Ave}\n[D]nove',
            baseVersion: 1,
            submitted: false,
        });
        s.session.saveSong(id, '{title: Ave}\n[D]nove');
        await flush();
        expect(s.store.songDoc(Lib, id)).toMatchObject({version: 2, source: '{title: Ave}\n[D]nove'});
        expect(s.store.docs.has(`libraries/${Lib}/songs/${id}/revisions/2`)).toBe(true);
        expect(s.drafts.load(Lib, id)).toBeNull();
        const revisions = await s.session.revisions(id);
        expect(revisions.map((r) => r.version)).toEqual([2, 1]);
    });

    it('does not write when the text is unchanged', () => {
        const s = setup();
        const id = seed(s);
        const before = s.store.commits.length;
        s.session.saveSong(id, '{title: Ave}\n[C]ahoj');
        expect(s.store.commits.length).toBe(before);
    });

    it('soft deletes to the trash as a new version and restores it', () => {
        const s = setup();
        const id = seed(s);
        s.session.deleteSong(id);
        expect(s.session.entries()).toEqual([]);
        expect(s.session.trash().map((t) => t.id)).toEqual([id]);
        expect(s.store.songDoc(Lib, id)).toMatchObject({deleted: true, version: 2});
        s.session.restoreSong(id);
        expect(s.session.entries().map((e) => e.id)).toEqual([id]);
        expect(s.store.songDoc(Lib, id)).toMatchObject({deleted: false, version: 3});
    });

    it('shows saving and waiting-for-connection states from snapshot metadata', async () => {
        const s = setup();
        const id = seed(s);
        expect(s.session.songSync(id)).toBe('saved');
        s.store.goOffline();
        s.session.saveSong(id, '{title: Ave}\n[E]offline');
        expect(s.session.songSync(id)).toBe('offline');
        expect(s.session.sync()).toBe('offline');
        s.store.fromCache = false;
        s.store.goOnline();
        await flush();
        expect(s.session.songSync(id)).toBe('saved');
    });
});

describe('SharedSession live session', () => {
    it('publishes leader state and followers observe it', async () => {
        const s = setup();
        const id = seed(s);
        expect(s.session.activeLeader()).toBeNull();
        s.session.beginLeading(id, 'pl1', -2);
        await flush();
        expect(s.session.isLeader()).toBe(true);
        expect(s.session.activeLeader()).toMatchObject({
            leaderUid: 'me',
            songId: id,
            playlistId: 'pl1',
            transpose: -2,
            active: true,
        });

        // second client sees it
        const follower = s.make('other');
        await flush();
        expect(follower.isLeader()).toBe(false);
        expect(follower.activeLeader()?.songId).toBe(id);
        expect(follower.activeLeader()?.transpose).toBe(-2);
        expect(follower.activeLeaders().map((x) => x.leaderUid)).toEqual(['me']);

        s.session.publishLive(id, 'pl1', 3);
        await flush();
        expect(follower.activeLeader()?.transpose).toBe(3);

        s.session.stopLeading();
        await flush();
        expect(s.session.isLeader()).toBe(false);
        expect(follower.activeLeader()).toBeNull();
    });

    it('supports multiple active leaders and lets follower choose who to follow', async () => {
        const s = setup();
        const a = seed(s, '{title: A}\n[C]a');
        const b = seed(s, '{title: B}\n[D]b');

        const leaderA = s.session; // me
        const leaderB = s.make('other');
        const follower = s.make('third');
        await flush();

        leaderA.beginLeading(a, null, 0);
        leaderB.beginLeading(b, null, 2);
        await flush();

        expect(
            leaderA
                .activeLeaders()
                .map((x) => x.leaderUid)
                .sort(),
        ).toEqual(['me', 'other']);
        expect(
            follower
                .activeLeaders()
                .map((x) => x.leaderUid)
                .sort(),
        ).toEqual(['me', 'other']);
        // follower sees one of them by default
        expect(follower.activeLeader()?.leaderUid).toBeTruthy();

        follower.followLeader('other');
        expect(follower.following()).toBe(true);
        expect(follower.activeLeader()?.leaderUid).toBe('other');

        follower.followLeader('me');
        expect(follower.activeLeader()?.leaderUid).toBe('me');

        // stop one leader - follower should still see remaining if followed one is gone (falls back)
        leaderB.stopLeading();
        await flush();
        expect(follower.activeLeaders().map((x) => x.leaderUid)).toEqual(['me']);
        expect(follower.activeLeader()?.leaderUid).toBe('me');
    });

    const sessionDoc = (leaderUid: string, leaderName: string, updatedAt: number) => ({
        leaderUid,
        leaderName,
        songId: null,
        playlistId: null,
        transpose: 0,
        updatedAt,
        active: true,
    });

    /** Updates session documents and notifies watchers without triggering startup cleanup again. */
    const setSessions = (store: FakeSharedStore, docs: Array<[string, Record<string, unknown>]>) => {
        for (const [id, data] of docs) {
            store.docs.set(`libraries/${Lib}/sessions/${id}`, data);
        }
        return store.commit([]);
    };

    it('shows one leader per user when a legacy main document duplicates an active leader', async () => {
        const s = setup();
        const follower = s.make('third');
        await flush();
        await setSessions(s.store, [
            ['main', sessionDoc('other', 'Ona', 900)],
            ['other', sessionDoc('other', 'Ona', 1000)],
            ['third', sessionDoc('third', 'Karel', 1100)],
        ]);
        await flush();

        expect(follower.activeLeaders().map((x) => [x.id, x.leaderUid])).toEqual([
            ['other', 'other'],
            ['third', 'third'],
        ]);
        expect(s.session.activeLeaders().map((x) => x.leaderUid)).toEqual(['other', 'third']);
        // A legacy main document never makes its leader believe they are still presenting.
        expect(s.session.isLeader()).toBe(false);
    });

    it('clears legacy and own leftover sessions on startup while keeping other active leaders', async () => {
        const s = setup((store) => {
            store.docs.set(`libraries/${Lib}/sessions/main`, sessionDoc('me', 'Já', 900));
            store.docs.set(`libraries/${Lib}/sessions/me`, sessionDoc('me', 'Já', 1000));
            store.docs.set(`libraries/${Lib}/sessions/other`, sessionDoc('other', 'Ona', 1100));
        });
        const follower = s.make('third');
        await flush();

        expect(s.store.docs.get(`libraries/${Lib}/sessions/main`)).toMatchObject({active: false});
        expect(s.store.docs.get(`libraries/${Lib}/sessions/me`)).toMatchObject({active: false});
        expect(s.store.docs.get(`libraries/${Lib}/sessions/other`)).toMatchObject({active: true});
        expect(follower.activeLeaders().map((x) => [x.id, x.leaderUid])).toEqual([['other', 'other']]);
        expect(s.session.activeLeaders().map((x) => x.leaderUid)).toEqual(['other']);
        expect(s.session.isLeader()).toBe(false);
        expect(follower.error()).toBeNull();
    });

    it('ignores denied startup cleanup writes while still deactivating allowed sessions', async () => {
        const s = setup();
        await setSessions(s.store, [
            ['main', sessionDoc('other', 'Ona', 900)],
            ['me', sessionDoc('me', 'Já', 1000)],
        ]);
        s.store.rejectNext = {code: 'permission-denied'};
        const restarting = s.make();
        await flush();

        expect(restarting.error()).toBeNull();
        expect(restarting.activeLeaders()).toEqual([]);
        const inactive = ['main', 'me'].filter((id) => s.store.docs.get(`libraries/${Lib}/sessions/${id}`)?.['active'] === false);
        expect(inactive).toHaveLength(1);
    });
});

describe('SharedSession conflicts', () => {
    it('opens the conflict dialog on save when someone else saved meanwhile, without writing', () => {
        const s = setup();
        const id = seed(s);
        s.session.beginEdit(id);
        s.store.remoteEdit(Lib, id, '{title: Ave}\n[F]jejich', 'other');
        const commits = s.store.commits.length;
        s.session.saveSong(id, '{title: Ave}\n[A]moje');
        expect(s.store.commits.length).toBe(commits);
        expect(s.session.conflict()).toMatchObject({
            songId: id,
            mine: '{title: Ave}\n[A]moje',
            baseVersion: 1,
            origin: 'save',
        });
        expect(s.session.conflict()?.theirs.version).toBe(2);
        expect(s.session.memberName('other')).toBe('Ona');
    });

    it('opens the conflict dialog as soon as the live snapshot moves past the edit base', () => {
        const s = setup();
        const id = seed(s);
        s.session.beginEdit(id);
        s.session.setDraft(id, '{title: Ave}\n[A]rozepsano');
        expect(s.session.remoteAhead()).toBe(false);
        s.store.remoteEdit(Lib, id, '{title: Ave}\n[F]jejich', 'other');
        expect(s.session.remoteAhead()).toBe(true);
        expect(s.session.conflict()).toMatchObject({
            origin: 'live',
            mine: '{title: Ave}\n[A]rozepsano',
        });
    });

    it('keep mine saves on top of the latest remote version', async () => {
        const s = setup();
        const id = seed(s);
        s.session.beginEdit(id);
        s.store.remoteEdit(Lib, id, '{title: Ave}\n[F]jejich', 'other');
        s.session.saveSong(id, '{title: Ave}\n[A]moje');
        s.session.keepMine();
        await flush();
        expect(s.session.conflict()).toBeNull();
        expect(s.store.songDoc(Lib, id)).toMatchObject({version: 3, source: '{title: Ave}\n[A]moje'});
        const revisions = await s.session.revisions(id);
        expect(revisions.map((r) => [r.version, r.updatedBy])).toEqual([
            [3, 'me'],
            [2, 'other'],
            [1, 'me'],
        ]);
    });

    it('take theirs discards my text and the draft', async () => {
        const s = setup();
        const id = seed(s);
        s.session.beginEdit(id);
        s.session.setDraft(id, '{title: Ave}\n[A]moje');
        s.store.remoteEdit(Lib, id, '{title: Ave}\n[F]jejich', 'other');
        s.session.saveSong(id, '{title: Ave}\n[A]moje');
        s.session.takeTheirs();
        await flush();
        expect(s.session.conflict()).toBeNull();
        expect(s.drafts.load(Lib, id)).toBeNull();
        expect(s.store.songDoc(Lib, id)).toMatchObject({
            version: 2,
            source: '{title: Ave}\n[F]jejich',
        });
    });

    it('turns a write rejected by the server (stale base, snapshot lagging) into a conflict and keeps the draft', async () => {
        const s = setup();
        const id = seed(s);
        s.session.beginEdit(id);
        s.store.remoteEdit(Lib, id, '{title: Ave}\n[F]jejich', 'other', false);
        s.session.saveSong(id, '{title: Ave}\n[A]moje');
        await flush();
        expect(s.store.songDoc(Lib, id)).toMatchObject({
            version: 2,
            source: '{title: Ave}\n[F]jejich',
        });
        expect(s.session.conflict()).toMatchObject({mine: '{title: Ave}\n[A]moje', baseVersion: 1});
        expect(s.session.conflict()?.theirs.version).toBe(2);
        expect(s.drafts.load(Lib, id)?.source).toBe('{title: Ave}\n[A]moje');
    });

    it('reports a rejected write without a newer remote version as an error and keeps the draft', async () => {
        const s = setup();
        const id = seed(s);
        s.store.rejectNext = {code: 'permission-denied'};
        s.session.saveSong(id, '{title: Ave}\n[A]moje');
        await flush();
        expect(s.session.conflict()).toBeNull();
        expect(s.session.error()).toContain('Uložení písně se nezdařilo');
        expect(s.drafts.load(Lib, id)).toMatchObject({
            source: '{title: Ave}\n[A]moje',
            submitted: true,
        });
    });

    it('offers drafts that were never acknowledged as recovered conflicts in the next session', async () => {
        const s = setup();
        const id = seed(s);
        s.drafts.save({
            libraryId: Lib,
            songId: id,
            source: '{title: Ave}\n[B]ztracene',
            baseVersion: 1,
            submitted: true,
        });
        s.drafts.save({libraryId: Lib, songId: 'gone', source: 'x', baseVersion: 1, submitted: true});
        s.drafts.save({
            libraryId: Lib,
            songId: `${id}same`,
            source: 'y',
            baseVersion: 1,
            submitted: true,
        });
        s.session.stop();
        const next = s.make();
        await flush();
        expect(next.recovered().map((c) => [c.songId, c.mine, c.origin])).toEqual([[id, '{title: Ave}\n[B]ztracene', 'recovered']]);
        expect(s.drafts.load(Lib, 'gone')).toBeNull();
        next.openRecovered(id);
        expect(next.conflict()?.songId).toBe(id);
        next.takeTheirs();
        expect(next.recovered()).toEqual([]);
        expect(s.drafts.load(Lib, id)).toBeNull();
    });

    it('drops drafts whose text already reached the server', async () => {
        const s = setup();
        const id = seed(s);
        s.drafts.save({
            libraryId: Lib,
            songId: id,
            source: '{title: Ave}\n[C]ahoj',
            baseVersion: 1,
            submitted: true,
        });
        s.session.stop();
        const next = s.make();
        await flush();
        expect(next.recovered()).toEqual([]);
        expect(s.drafts.load(Lib, id)).toBeNull();
    });
});

describe('SharedSession playlists, invites, members, upload', () => {
    it('creates, updates and soft deletes playlists with growing versions', () => {
        const s = setup();
        const song = seed(s);
        const id = s.session.createPlaylist(' Mše ') as string;
        expect(s.session.playlists()).toEqual([{id, name: 'Mše', songIds: []}]);
        s.session.savePlaylist({id, name: 'Mše 2', songIds: [song]});
        expect(s.session.playlists()).toEqual([{id, name: 'Mše 2', songIds: [song]}]);
        s.session.deletePlaylist(id);
        expect(s.session.playlists()).toEqual([]);
        expect(s.store.docs.get(`libraries/${Lib}/playlists/${id}`)).toMatchObject({
            version: 3,
            deleted: true,
        });
    });

    it('refuses a blank playlist name with an error message', () => {
        const s = setup();
        expect(s.session.createPlaylist('  ')).toBeNull();
        expect(s.session.error()).toContain('Název playlistu');
    });

    it('creates an invite with a link valid for 7 days and revokes it', async () => {
        const s = setup();
        const invite = await s.session.createInvite();
        expect(invite.link).toBe(`https://x.test/app/#/join/${invite.code}`);
        expect(invite.expiresAtMs).toBe(1_000 + 7 * 86_400_000);
        expect(s.store.docs.get(`invites/${invite.code}`)).toMatchObject({
            libraryId: Lib,
            createdBy: 'me',
        });
        expect(s.session.invites()).toHaveLength(1);
        await s.session.revokeInvite(invite.code);
        expect(s.store.docs.has(`invites/${invite.code}`)).toBe(false);
        expect(s.session.invites()).toEqual([]);
    });

    it('removes a member with their mirror, and a member can leave', async () => {
        const s = setup();
        s.store.docs.set('users/other/memberships/libA', {libraryId: Lib});
        await s.session.removeMember('other');
        expect(s.store.docs.has(`libraries/${Lib}/members/other`)).toBe(false);
        expect(s.store.docs.has('users/other/memberships/libA')).toBe(false);
        s.store.docs.set('users/me/memberships/libA', {libraryId: Lib});
        await s.session.leave();
        expect(s.store.docs.has('users/me/memberships/libA')).toBe(false);
    });

    it('uploads local songs in batches of 200 songs, skipping duplicates', async () => {
        const s = setup();
        seed(s, '{title: Stara}\n[C]a');
        const local = Array.from({length: 450}, (_, i) => ({
            title: `P${i}`,
            source: `{title: P${i}}\n[C]${i}`,
        }));
        local.push({title: 'Stara', source: '{title: Stara}\n[C]a'});
        const before = s.store.commits.length;
        const result = await s.session.uploadSongs(local);
        expect(result).toMatchObject({uploaded: 450, skipped: 1});
        expect(result.ids).toHaveLength(451);
        expect(result.ids[450]).toBe(s.session.entries().find((e) => e.title === 'Stara')?.id);
        const batches = s.store.commits.slice(before).map((b) => b.length);
        expect(batches).toEqual([400, 400, 100]);
        expect(s.session.entries()).toHaveLength(451);
    });

    it('lists uploaded songs in entries() right after the upload', async () => {
        const s = setup();
        await s.session.uploadSongs([
            {title: 'Zora', source: '{title: Zora}\n[C]a'},
            {title: 'Alej', source: '{title: Alej}\n[D]b'},
        ]);
        expect(s.session.entries().map((e) => e.title)).toEqual(['Alej', 'Zora']);
    });

    it('reports an upload that the server rejects as a readable permission error', async () => {
        const s = setup();
        s.store.rejectNext = {
            code: 'permission-denied',
            message: 'Missing or insufficient permissions.',
        };
        await expect(s.session.uploadSongs([{title: 'A', source: '{title: A}\n[C]x'}])).rejects.toThrow(
            /Nemáte oprávnění zapisovat.*pravidla Firestoru/,
        );
    });

    it('does not wait forever for an offline upload and reports it as queued', async () => {
        const s = setup();
        s.store.offline = true;
        const result = await s.session.uploadSongs([
            {title: 'A', source: '{title: A}\n[C]x'},
            {title: 'B', source: '{title: B}\n[C]y'},
            {title: 'C', source: '{title: C}\n[C]z'},
        ]);
        expect(result).toMatchObject({uploaded: 3, skipped: 0, queued: 3});
        expect(s.session.entries()).toHaveLength(3);
        s.store.goOnline();
        expect(s.session.error()).toBeNull();
    });
});

afterEach(() => TestBed.resetTestingModule());
