// Integration: the batches the Angular app really produces (write plans + the shared plan->batch
// mapping used by the Firestore store) are executed against firestore.rules in the emulator.

import {assertFails, assertSucceeds, type RulesTestEnvironment} from '@firebase/rules-unit-testing';
import {doc, type Firestore, getDoc, serverTimestamp, Timestamp, writeBatch} from 'firebase/firestore';
import {afterAll, beforeAll, beforeEach, describe, it} from 'vitest';
import {UploadChunk} from '../../../apps/angular/src/app/shared/chunk';
import {buildBatch} from '../../../apps/angular/src/app/shared/write-mapping';
import {
    planCreateInvite,
    planCreateLibrary,
    planCreatePlaylist,
    planCreateSong,
    planJoin,
    planRemoveMember,
    planRevokeInvite,
    planUpdatePlaylist,
    planUpdateSong,
    planUpload,
    type WriteOp,
} from '../../../apps/angular/src/app/shared/write-plans';
import {createEnv, Editor, ExpiredInvite, Lib, Owner, Playlist, Song, Stranger, seed, ValidInvite} from './helpers';

let env: RulesTestEnvironment;
const as = (uid: string): Firestore => env.authenticatedContext(uid).firestore() as unknown as Firestore;

/** Same mapping as the app's FirestoreSharedStore.commit, but without committing yet. */
function commit(db: Firestore, ops: Array<WriteOp>): Promise<void> {
    return buildBatch(ops, {
        serverTimestamp,
        timestampFromMillis: (ms) => Timestamp.fromMillis(ms),
        docRef: (path) => doc(db, path),
        newBatch: () => writeBatch(db),
    }).commit();
}

const Day = 24 * 60 * 60 * 1000;
const NewLib = 'lib-new-choir-22';
const NewInvite = 'newInviteCodeMnopqrstu2345';
const Src = '{title: How Great}\n[C]How great is our God';
const Src2 = '{title: How Great}\n[D]How great is our God, sing with me';

beforeAll(async () => {
    env = await createEnv();
});
afterAll(async () => {
    await env.cleanup();
});
beforeEach(async () => {
    await seed(env);
});

describe('app plans accepted by the rules', () => {
    it('creates a library (library + owner member + mirror)', async () => {
        await assertSucceeds(
            commit(
                as(Stranger),
                planCreateLibrary({
                    libraryId: NewLib,
                    name: 'New Choir',
                    uid: Stranger,
                    displayName: 'Stan',
                }),
            ),
        );
        await assertSucceeds(getDoc(doc(as(Stranger), 'libraries', NewLib)));
    });

    it('owner creates an invite, editor-to-be reads it and joins with the planned batch', async () => {
        await assertSucceeds(
            commit(
                as(Owner),
                planCreateInvite({
                    code: NewInvite,
                    libraryId: Lib,
                    uid: Owner,
                    expiresAtMs: Date.now() + 7 * Day,
                }),
            ),
        );
        await assertSucceeds(getDoc(doc(as(Stranger), 'invites', NewInvite)));
        await assertSucceeds(commit(as(Stranger), planJoin({libraryId: Lib, uid: Stranger, displayName: 'Stan', inviteCode: NewInvite})));
        await assertSucceeds(getDoc(doc(as(Stranger), 'libraries', Lib, 'songs', Song)));
    });

    it('creates a song (v1 + revision 1)', async () => {
        await assertSucceeds(commit(as(Editor), planCreateSong({libraryId: Lib, id: 'song-new-1', source: Src, uid: Editor})));
    });

    it('edits a song (v2 + revision 2)', async () => {
        await assertSucceeds(commit(as(Editor), planUpdateSong({libraryId: Lib, id: Song, source: Src2, baseVersion: 1, uid: Editor})));
    });

    it('soft deletes, restores and restores from history (each a new version)', async () => {
        const db = as(Owner);
        await assertSucceeds(
            commit(
                db,
                planUpdateSong({
                    libraryId: Lib,
                    id: Song,
                    source: Src,
                    baseVersion: 1,
                    uid: Owner,
                    deleted: true,
                }),
            ),
        );
        await assertSucceeds(commit(db, planUpdateSong({libraryId: Lib, id: Song, source: Src, baseVersion: 2, uid: Owner})));
        // restore from history: revision 1 source written as version 4
        await assertSucceeds(
            commit(
                db,
                planUpdateSong({
                    libraryId: Lib,
                    id: Song,
                    source: '{title: Amazing Grace}\n[G]Amazing grace',
                    baseVersion: 3,
                    uid: Owner,
                }),
            ),
        );
    });

    it('creates, updates and soft deletes a playlist', async () => {
        const db = as(Editor);
        await assertSucceeds(commit(db, planCreatePlaylist({libraryId: Lib, id: 'pl-new', name: 'Easter', uid: Editor})));
        await assertSucceeds(
            commit(
                db,
                planUpdatePlaylist({
                    libraryId: Lib,
                    id: 'pl-new',
                    name: 'Easter 2',
                    songIds: [Song, 'song-x'],
                    baseVersion: 1,
                    uid: Editor,
                }),
            ),
        );
        await assertSucceeds(
            commit(
                db,
                planUpdatePlaylist({
                    libraryId: Lib,
                    id: Playlist,
                    name: 'Sunday',
                    songIds: [Song],
                    baseVersion: 1,
                    uid: Editor,
                    deleted: true,
                }),
            ),
        );
    });

    describe('upload chunks', () => {
        const songs = (n: number) =>
            Array.from({length: n}, (_, i) => ({
                id: `up-${i}`,
                source: `{title: Upload ${i * 7 + 3}}\n[G]line ${i}`,
            }));

        it('accepts the app chunk size', async () => {
            const [first] = planUpload({
                libraryId: Lib,
                uid: Editor,
                songs: songs(UploadChunk),
                chunkSize: UploadChunk,
            });
            await assertSucceeds(commit(as(Editor), first ?? []));
        });

        it('accepts the maximum batch (500 operations = 250 songs)', async () => {
            const [first] = planUpload({
                libraryId: Lib,
                uid: Editor,
                songs: songs(250),
                chunkSize: 250,
            });
            await assertSucceeds(commit(as(Editor), first ?? []));
        });
    });

    it('owner removes a member, editor leaves, owner revokes an invite', async () => {
        await assertSucceeds(commit(as(Owner), planRemoveMember(Lib, Editor)));
        await seed(env);
        await assertSucceeds(commit(as(Editor), planRemoveMember(Lib, Editor)));
        await assertSucceeds(commit(as(Owner), planRevokeInvite(ValidInvite)));
    });
});

describe('wrong variants of the app plans are rejected', () => {
    const update = (over: Partial<Parameters<typeof planUpdateSong>[0]> = {}) =>
        planUpdateSong({
            libraryId: Lib,
            id: Song,
            source: Src2,
            baseVersion: 1,
            uid: Editor,
            ...over,
        });

    it('song update without its revision', async () => {
        const ops = update().filter((o) => !o.path.includes('/revisions/'));
        await assertFails(commit(as(Editor), ops));
    });

    it('song update with a wrong version (stale base)', async () => {
        await assertFails(commit(as(Editor), update({baseVersion: 4})));
        await assertFails(commit(as(Editor), update({baseVersion: 0})));
    });

    it('song update with a forged updatedBy', async () => {
        await assertFails(commit(as(Editor), update({uid: Owner})));
    });

    it('song and playlist writes by a non-member', async () => {
        await assertFails(commit(as(Stranger), update({uid: Stranger})));
        await assertFails(commit(as(Stranger), planCreateSong({libraryId: Lib, id: 'x', source: Src, uid: Stranger})));
        await assertFails(commit(as(Stranger), planCreatePlaylist({libraryId: Lib, id: 'pl-x', name: 'x', uid: Stranger})));
    });

    it('join with an expired invite, or without the mirror', async () => {
        const join = (code: string) => planJoin({libraryId: Lib, uid: Stranger, displayName: 'Stan', inviteCode: code});
        await assertFails(commit(as(Stranger), join(ExpiredInvite)));
        await assertFails(commit(as(Stranger), join(ValidInvite).slice(0, 1)));
    });

    it('non-owner creates an invite; editor removes another member', async () => {
        await assertFails(
            commit(
                as(Editor),
                planCreateInvite({
                    code: NewInvite,
                    libraryId: Lib,
                    uid: Editor,
                    expiresAtMs: Date.now() + Day,
                }),
            ),
        );
        await assertFails(commit(as(Editor), planRemoveMember(Lib, Owner)));
    });

    it('library creation without the owner mirror', async () => {
        const ops = planCreateLibrary({
            libraryId: NewLib,
            name: 'New Choir',
            uid: Stranger,
            displayName: 'Stan',
        }).filter((o) => !o.path.startsWith('users/'));
        await assertFails(commit(as(Stranger), ops));
    });
});
