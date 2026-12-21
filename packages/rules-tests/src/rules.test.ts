import {assertFails, assertSucceeds, type RulesTestEnvironment} from '@firebase/rules-unit-testing';
import {
    collection,
    deleteDoc,
    doc,
    type Firestore,
    getDoc,
    getDocs,
    serverTimestamp,
    setDoc,
    Timestamp,
    updateDoc,
    writeBatch,
} from 'firebase/firestore';
import {afterAll, beforeAll, beforeEach, describe, it} from 'vitest';
import {createEnv, Editor, ExpiredInvite, ForeignInvite, inDays, Lib, Owner, Playlist, Song, Stranger, seed, ValidInvite} from './helpers';

let env: RulesTestEnvironment;
const as = (uid: string): Firestore => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const anon = (): Firestore => env.unauthenticatedContext().firestore() as unknown as Firestore;

beforeAll(async () => {
    env = await createEnv();
});
afterAll(async () => {
    await env.cleanup();
});
beforeEach(async () => {
    await seed(env);
});

const songRef = (db: Firestore, id = Song) => doc(db, 'libraries', Lib, 'songs', id);
const revRef = (db: Firestore, version: number, id = Song) => doc(db, 'libraries', Lib, 'songs', id, 'revisions', String(version));

function songData(uid: string, version: number, source: string, extra: Record<string, unknown> = {}) {
    return {
        source,
        title: `Song ${version}`,
        version,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
        deleted: false,
        ...extra,
    };
}
function revData(uid: string, version: number, source: string) {
    return {source, version, updatedAt: serverTimestamp(), updatedBy: uid};
}
async function saveSong(db: Firestore, uid: string, version: number, source: string, id = Song) {
    const batch = writeBatch(db);
    batch.set(songRef(db, id), songData(uid, version, source));
    batch.set(revRef(db, version, id), revData(uid, version, source));
    await batch.commit();
}

describe('library creation', () => {
    const newLib = 'lib-new-24';
    async function create(db: Firestore, uid: string, withMember: boolean, withMirror: boolean, role = 'owner') {
        const batch = writeBatch(db);
        batch.set(doc(db, 'libraries', newLib), {
            name: 'Choir',
            ownerUid: uid,
            createdAt: serverTimestamp(),
        });
        if (withMember) {
            batch.set(doc(db, 'libraries', newLib, 'members', uid), {
                role,
                displayName: 'Newbie',
                joinedAt: serverTimestamp(),
            });
        }
        if (withMirror) {
            batch.set(doc(db, 'users', uid, 'memberships', newLib), {
                libraryId: newLib,
                name: 'Choir',
                role,
            });
        }
        await batch.commit();
    }

    it('allows creating a library with owner member and mirror in one batch', async () => {
        await assertSucceeds(create(as(Stranger), Stranger, true, true));
        await assertSucceeds(getDoc(doc(as(Stranger), 'libraries', newLib)));
    });

    it('denies a library without the member document', async () => {
        await assertFails(create(as(Stranger), Stranger, false, true));
    });

    it('denies a library without the membership mirror', async () => {
        await assertFails(create(as(Stranger), Stranger, true, false));
    });

    it('denies a library whose ownerUid is somebody else', async () => {
        const db = as(Stranger);
        const batch = writeBatch(db);
        batch.set(doc(db, 'libraries', newLib), {
            name: 'Choir',
            ownerUid: Owner,
            createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'libraries', newLib, 'members', Stranger), {
            role: 'owner',
            displayName: 'x',
            joinedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'users', Stranger, 'memberships', newLib), {
            libraryId: newLib,
            name: 'Choir',
            role: 'owner',
        });
        await assertFails(batch.commit());
    });

    it('denies creating an owner member document in an existing library', async () => {
        const db = as(Stranger);
        const batch = writeBatch(db);
        batch.set(doc(db, 'libraries', Lib, 'members', Stranger), {
            role: 'owner',
            displayName: 'x',
            joinedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'users', Stranger, 'memberships', Lib), {
            libraryId: Lib,
            name: 'Garage Band',
            role: 'owner',
        });
        await assertFails(batch.commit());
    });

    it('denies unauthenticated creation', async () => {
        await assertFails(
            setDoc(doc(anon(), 'libraries', newLib), {
                name: 'x',
                ownerUid: 'a',
                createdAt: serverTimestamp(),
            }),
        );
    });

    it('denies deleting a library, even for the owner', async () => {
        await assertFails(deleteDoc(doc(as(Owner), 'libraries', Lib)));
    });
});

describe('library read and update', () => {
    it('lets members read the library and its members', async () => {
        await assertSucceeds(getDoc(doc(as(Editor), 'libraries', Lib)));
        await assertSucceeds(getDocs(collection(as(Editor), 'libraries', Lib, 'members')));
    });

    it('lets the owner rename the library', async () => {
        await assertSucceeds(updateDoc(doc(as(Owner), 'libraries', Lib), {name: 'Renamed Band'}));
    });

    it('denies an editor renaming the library', async () => {
        await assertFails(updateDoc(doc(as(Editor), 'libraries', Lib), {name: 'Hijacked'}));
    });

    it('denies the owner changing ownerUid', async () => {
        await assertFails(updateDoc(doc(as(Owner), 'libraries', Lib), {ownerUid: Editor}));
    });

    it('denies a non-member reading the library, members, songs and playlists', async () => {
        const db = as(Stranger);
        await assertFails(getDoc(doc(db, 'libraries', Lib)));
        await assertFails(getDocs(collection(db, 'libraries', Lib, 'members')));
        await assertFails(getDoc(songRef(db)));
        await assertFails(getDocs(collection(db, 'libraries', Lib, 'songs')));
        await assertFails(getDoc(doc(db, 'libraries', Lib, 'playlists', Playlist)));
    });

    it('denies unauthenticated reads', async () => {
        await assertFails(getDoc(doc(anon(), 'libraries', Lib)));
    });
});

describe('joining with an invite', () => {
    async function join(code: string | undefined, role = 'editor', mirrorRole = 'editor', lib = Lib) {
        const db = as(Stranger);
        const batch = writeBatch(db);
        batch.set(doc(db, 'libraries', lib, 'members', Stranger), {
            role,
            displayName: 'Sam',
            joinedAt: serverTimestamp(),
            ...(code ? {inviteCode: code} : {}),
        });
        batch.set(doc(db, 'users', Stranger, 'memberships', lib), {
            libraryId: lib,
            name: 'Library',
            role: mirrorRole,
        });
        await batch.commit();
    }

    it('allows joining as editor with a valid invite', async () => {
        await assertSucceeds(join(ValidInvite));
        await assertSucceeds(getDoc(songRef(as(Stranger))));
    });

    it('denies joining with an expired invite', async () => {
        await assertFails(join(ExpiredInvite));
    });

    it('denies joining with an invite of another library', async () => {
        await assertFails(join(ForeignInvite));
    });

    it('denies joining with a nonexistent invite', async () => {
        await assertFails(join('doesNotExistCode0123456789ab'));
    });

    it('denies joining without an invite code', async () => {
        await assertFails(join(undefined));
    });

    it('denies joining as owner with a valid invite', async () => {
        await assertFails(join(ValidInvite, 'owner', 'owner'));
    });

    it('denies joining without the mirror document', async () => {
        const db = as(Stranger);
        await assertFails(
            setDoc(doc(db, 'libraries', Lib, 'members', Stranger), {
                role: 'editor',
                displayName: 'Sam',
                joinedAt: serverTimestamp(),
                inviteCode: ValidInvite,
            }),
        );
    });

    it('denies a mirror with a role different from the member document', async () => {
        await assertFails(join(ValidInvite, 'editor', 'owner'));
    });

    it('denies adding another user as a member', async () => {
        const db = as(Stranger);
        await assertFails(
            setDoc(doc(db, 'libraries', Lib, 'members', 'uid-victim-11'), {
                role: 'editor',
                displayName: 'Vic',
                joinedAt: serverTimestamp(),
                inviteCode: ValidInvite,
            }),
        );
    });

    it('denies even the owner adding another user directly', async () => {
        await assertFails(
            setDoc(doc(as(Owner), 'libraries', Lib, 'members', 'uid-friend-12'), {
                role: 'editor',
                displayName: 'Fred',
                joinedAt: serverTimestamp(),
            }),
        );
    });

    it('denies a member promoting themselves', async () => {
        await assertFails(updateDoc(doc(as(Editor), 'libraries', Lib, 'members', Editor), {role: 'owner'}));
    });
});

describe('member removal and membership mirror', () => {
    it('lets the owner remove an editor together with the mirror', async () => {
        const db = as(Owner);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'libraries', Lib, 'members', Editor));
        batch.delete(doc(db, 'users', Editor, 'memberships', Lib));
        await assertSucceeds(batch.commit());
    });

    it('lets an editor leave', async () => {
        const db = as(Editor);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'libraries', Lib, 'members', Editor));
        batch.delete(doc(db, 'users', Editor, 'memberships', Lib));
        await assertSucceeds(batch.commit());
    });

    it('denies an editor removing another member', async () => {
        await assertFails(deleteDoc(doc(as(Editor), 'libraries', Lib, 'members', Owner)));
    });

    it('denies the owner removing themselves', async () => {
        await assertFails(deleteDoc(doc(as(Owner), 'libraries', Lib, 'members', Owner)));
    });

    it('denies a stranger removing a member', async () => {
        await assertFails(deleteDoc(doc(as(Stranger), 'libraries', Lib, 'members', Editor)));
    });

    it('lets users read only their own mirror', async () => {
        await assertSucceeds(getDocs(collection(as(Editor), 'users', Editor, 'memberships')));
        await assertFails(getDoc(doc(as(Editor), 'users', Owner, 'memberships', Lib)));
    });

    it('lets the owner rename the mirror of a member', async () => {
        await assertSucceeds(updateDoc(doc(as(Owner), 'users', Editor, 'memberships', Lib), {name: 'Renamed Band'}));
    });

    it('denies a user editing their own mirror role', async () => {
        await assertFails(updateDoc(doc(as(Editor), 'users', Editor, 'memberships', Lib), {role: 'owner'}));
    });

    it('denies writing another user mirror', async () => {
        await assertFails(
            setDoc(doc(as(Stranger), 'users', Owner, 'memberships', 'lib-evil'), {
                libraryId: 'lib-evil',
                name: 'x',
                role: 'editor',
            }),
        );
    });
});

describe('invites', () => {
    const newCode = 'freshInviteCode0123456789abc';

    it('lets the owner create an invite expiring within 30 days', async () => {
        await assertSucceeds(
            setDoc(doc(as(Owner), 'invites', newCode), {
                libraryId: Lib,
                createdBy: Owner,
                expiresAt: inDays(7),
            }),
        );
    });

    it('lets the owner delete an invite', async () => {
        await assertSucceeds(deleteDoc(doc(as(Owner), 'invites', ValidInvite)));
    });

    it('allows a signed-in user to get an invite by code', async () => {
        await assertSucceeds(getDoc(doc(as(Stranger), 'invites', ValidInvite)));
    });

    it('denies listing invites', async () => {
        await assertFails(getDocs(collection(as(Owner), 'invites')));
        await assertFails(getDocs(collection(as(Stranger), 'invites')));
    });

    it('denies unauthenticated get', async () => {
        await assertFails(getDoc(doc(anon(), 'invites', ValidInvite)));
    });

    it('denies invite creation by a non-owner member', async () => {
        await assertFails(
            setDoc(doc(as(Editor), 'invites', newCode), {
                libraryId: Lib,
                createdBy: Editor,
                expiresAt: inDays(7),
            }),
        );
    });

    it('denies invite creation by a stranger', async () => {
        await assertFails(
            setDoc(doc(as(Stranger), 'invites', newCode), {
                libraryId: Lib,
                createdBy: Stranger,
                expiresAt: inDays(7),
            }),
        );
    });

    it('denies an invite expiring in the past', async () => {
        await assertFails(
            setDoc(doc(as(Owner), 'invites', newCode), {
                libraryId: Lib,
                createdBy: Owner,
                expiresAt: inDays(-2),
            }),
        );
    });

    it('denies an invite expiring in more than 30 days', async () => {
        await assertFails(
            setDoc(doc(as(Owner), 'invites', newCode), {
                libraryId: Lib,
                createdBy: Owner,
                expiresAt: inDays(45),
            }),
        );
    });

    it('denies an invite with a forged createdBy', async () => {
        await assertFails(
            setDoc(doc(as(Owner), 'invites', newCode), {
                libraryId: Lib,
                createdBy: Editor,
                expiresAt: inDays(7),
            }),
        );
    });

    it('denies an invite with a short guessable code', async () => {
        await assertFails(
            setDoc(doc(as(Owner), 'invites', 'abc123'), {
                libraryId: Lib,
                createdBy: Owner,
                expiresAt: inDays(7),
            }),
        );
    });

    it('denies updating an invite', async () => {
        await assertFails(updateDoc(doc(as(Owner), 'invites', ValidInvite), {expiresAt: inDays(20)}));
    });

    it('denies deleting an invite by a non-owner', async () => {
        await assertFails(deleteDoc(doc(as(Editor), 'invites', ValidInvite)));
    });
});

describe('songs', () => {
    const newSong = 'song-new-hymn';

    it('lets a member create a song with version 1 and revision 1', async () => {
        await assertSucceeds(saveSong(as(Editor), Editor, 1, '[C]Hello world', newSong));
    });

    it('lets a member update a song with version + 1 and a matching revision', async () => {
        await assertSucceeds(saveSong(as(Editor), Editor, 2, '[D]Version two text'));
    });

    it('lets a member soft delete a song as a regular update', async () => {
        const db = as(Owner);
        const batch = writeBatch(db);
        batch.set(songRef(db), songData(Owner, 2, 'gone', {deleted: true}));
        batch.set(revRef(db, 2), revData(Owner, 2, 'gone'));
        await assertSucceeds(batch.commit());
    });

    it('lets a member read songs and revisions', async () => {
        await assertSucceeds(getDoc(songRef(as(Editor))));
        await assertSucceeds(getDocs(collection(as(Editor), 'libraries', Lib, 'songs')));
        await assertSucceeds(getDoc(revRef(as(Editor), 1)));
    });

    it('denies creating a song with a version other than 1', async () => {
        await assertFails(saveSong(as(Editor), Editor, 3, '[C]x', newSong));
    });

    it('denies creating a song as already deleted', async () => {
        const db = as(Editor);
        const batch = writeBatch(db);
        batch.set(songRef(db, newSong), songData(Editor, 1, 'x', {deleted: true}));
        batch.set(revRef(db, 1, newSong), revData(Editor, 1, 'x'));
        await assertFails(batch.commit());
    });

    it('denies creating a song without its revision', async () => {
        await assertFails(setDoc(songRef(as(Editor), newSong), songData(Editor, 1, '[C]x')));
    });

    it('denies updating with a skipped version', async () => {
        await assertFails(saveSong(as(Editor), Editor, 4, 'skipped'));
    });

    it('denies updating with the same version (stale write)', async () => {
        await assertFails(saveSong(as(Editor), Editor, 1, 'stale write'));
    });

    it('denies updating without a revision', async () => {
        await assertFails(setDoc(songRef(as(Editor)), songData(Editor, 2, 'no revision')));
    });

    it('denies updating with a revision containing different source', async () => {
        const db = as(Editor);
        const batch = writeBatch(db);
        batch.set(songRef(db), songData(Editor, 2, 'text A'));
        batch.set(revRef(db, 2), revData(Editor, 2, 'text B'));
        await assertFails(batch.commit());
    });

    it('denies a forged updatedBy', async () => {
        const db = as(Editor);
        const batch = writeBatch(db);
        batch.set(songRef(db), songData(Owner, 2, 'forged'));
        batch.set(revRef(db, 2), revData(Owner, 2, 'forged'));
        await assertFails(batch.commit());
    });

    it('denies a client-supplied updatedAt', async () => {
        const db = as(Editor);
        const batch = writeBatch(db);
        batch.set(songRef(db), songData(Editor, 2, 'old', {updatedAt: Timestamp.fromMillis(1000)}));
        batch.set(revRef(db, 2), revData(Editor, 2, 'old'));
        await assertFails(batch.commit());
    });

    it('denies an oversized source', async () => {
        await assertFails(saveSong(as(Editor), Editor, 2, 'x'.repeat(100001)));
    });

    it('allows a source of exactly the maximum size', async () => {
        await assertSucceeds(saveSong(as(Editor), Editor, 2, 'y'.repeat(100000)));
    });

    it('denies an oversized title and extra fields', async () => {
        const db = as(Editor);
        await assertFails(setDoc(songRef(db), songData(Editor, 2, 's', {title: 't'.repeat(201)})));
        await assertFails(setDoc(songRef(db), songData(Editor, 2, 's', {admin: true})));
    });

    it('denies song writes by a non-member', async () => {
        await assertFails(saveSong(as(Stranger), Stranger, 2, 'intruder'));
        await assertFails(saveSong(as(Stranger), Stranger, 1, 'intruder', newSong));
    });

    it('denies hard deleting a song', async () => {
        await assertFails(deleteDoc(songRef(as(Owner))));
    });
});

describe('revisions', () => {
    it('denies updating an existing revision', async () => {
        await assertFails(updateDoc(revRef(as(Owner), 1), {source: 'rewritten history'}));
    });

    it('denies overwriting an existing revision via a new song version', async () => {
        const db = as(Owner);
        const batch = writeBatch(db);
        batch.set(revRef(db, 1), revData(Owner, 1, 'rewritten'));
        batch.set(songRef(db), songData(Owner, 1, 'rewritten'));
        await assertFails(batch.commit());
    });

    it('denies deleting a revision', async () => {
        await assertFails(deleteDoc(revRef(as(Owner), 1)));
    });

    it('denies a stray revision without the matching song version', async () => {
        await assertFails(setDoc(revRef(as(Editor), 2), revData(Editor, 2, 'stray')));
    });

    it('denies a revision whose id does not match its version', async () => {
        const db = as(Editor);
        const batch = writeBatch(db);
        batch.set(songRef(db), songData(Editor, 2, 'text'));
        batch.set(doc(db, 'libraries', Lib, 'songs', Song, 'revisions', 'abc'), revData(Editor, 2, 'text'));
        await assertFails(batch.commit());
    });
});

describe('live sessions', () => {
    const sessionRef = (db: Firestore, id = 'main') => doc(db, 'libraries', Lib, 'sessions', id);
    const sessionData = (uid: string, active = true) => ({
        leaderUid: uid,
        leaderName: 'Pepa',
        songId: Song,
        playlistId: null,
        transpose: 0,
        updatedAt: serverTimestamp(),
        active,
    });

    it('allows a member to start and update own active session', async () => {
        await assertSucceeds(setDoc(sessionRef(as(Owner)), sessionData(Owner, true)));
        await assertSucceeds(setDoc(sessionRef(as(Owner)), {...sessionData(Owner, true), transpose: 2, songId: 'other'}));
    });

    it('allows the leader to stop their session', async () => {
        await assertSucceeds(setDoc(sessionRef(as(Owner)), sessionData(Owner, true)));
        await assertSucceeds(
            setDoc(sessionRef(as(Owner)), {
                leaderUid: '',
                leaderName: '',
                songId: null,
                playlistId: null,
                transpose: 0,
                updatedAt: serverTimestamp(),
                active: false,
            }),
        );
    });

    it('denies a non-leader from hijacking an active session', async () => {
        await assertSucceeds(setDoc(sessionRef(as(Owner)), sessionData(Owner, true)));
        await assertFails(setDoc(sessionRef(as(Editor)), sessionData(Editor, true)));
    });

    it('allows owner to stop an abandoned active session', async () => {
        await assertSucceeds(setDoc(sessionRef(as(Editor)), sessionData(Editor, true)));
        await assertSucceeds(
            setDoc(sessionRef(as(Owner)), {
                leaderUid: '',
                leaderName: '',
                songId: null,
                playlistId: null,
                transpose: 0,
                updatedAt: serverTimestamp(),
                active: false,
            }),
        );
    });

    it('denies non-member read/write', async () => {
        await assertFails(getDoc(sessionRef(as(Stranger))));
        await assertFails(setDoc(sessionRef(as(Stranger)), sessionData(Stranger, true)));
    });
});

describe('playlists', () => {
    const playlistRef = (db: Firestore, id = Playlist) => doc(db, 'libraries', Lib, 'playlists', id);
    const data = (uid: string, version: number, extra: Record<string, unknown> = {}) => ({
        name: 'Evening',
        songIds: [Song, 'song-b'],
        version,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
        deleted: false,
        ...extra,
    });

    it('lets a member create a playlist with version 1', async () => {
        await assertSucceeds(setDoc(playlistRef(as(Editor), 'pl-new'), data(Editor, 1)));
    });

    it('lets a member update with version + 1', async () => {
        await assertSucceeds(setDoc(playlistRef(as(Editor)), data(Editor, 2)));
    });

    it('lets a member soft delete a playlist', async () => {
        await assertSucceeds(setDoc(playlistRef(as(Owner)), data(Owner, 2, {deleted: true})));
    });

    it('denies creating with a version other than 1', async () => {
        await assertFails(setDoc(playlistRef(as(Editor), 'pl-new'), data(Editor, 2)));
    });

    it('denies updating with a wrong version', async () => {
        await assertFails(setDoc(playlistRef(as(Editor)), data(Editor, 1)));
        await assertFails(setDoc(playlistRef(as(Editor)), data(Editor, 5)));
    });

    it('denies more than 500 songs', async () => {
        const songIds = Array.from({length: 501}, (_, i) => `s${i}`);
        await assertFails(setDoc(playlistRef(as(Editor)), data(Editor, 2, {songIds})));
    });

    it('denies a song id list with an excessive total length', async () => {
        // Element types cannot be checked in rules (join() coerces numbers), the total size is bounded instead.
        const songIds = Array.from({length: 400}, (_, i) => `${i}-`.padEnd(100, 'x'));
        await assertFails(setDoc(playlistRef(as(Editor)), data(Editor, 2, {songIds})));
    });

    it('denies a forged updatedBy', async () => {
        await assertFails(setDoc(playlistRef(as(Editor)), data(Owner, 2)));
    });

    it('denies writes by a non-member', async () => {
        await assertFails(setDoc(playlistRef(as(Stranger)), data(Stranger, 2)));
    });

    it('denies hard deleting a playlist', async () => {
        await assertFails(deleteDoc(playlistRef(as(Owner))));
    });
});

describe('default deny', () => {
    it('denies unknown collections', async () => {
        await assertFails(setDoc(doc(as(Owner), 'misc', 'x'), {a: 1}));
        await assertFails(getDoc(doc(as(Owner), 'misc', 'x')));
    });
});
