// Integration: the batches the Angular app really produces (write plans + the shared plan->batch
// mapping used by the Firestore store) are executed against firestore.rules in the emulator.
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { UPLOAD_CHUNK } from '../../../apps/angular/src/app/shared/chunk';
import { buildBatch } from '../../../apps/angular/src/app/shared/write-mapping';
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
import {
  createEnv,
  EDITOR,
  EXPIRED_INVITE,
  LIB,
  OWNER,
  PLAYLIST,
  seed,
  SONG,
  STRANGER,
  VALID_INVITE,
} from './helpers';

let env: RulesTestEnvironment;
const as = (uid: string): Firestore =>
  env.authenticatedContext(uid).firestore() as unknown as Firestore;

/** Same mapping as the app's FirestoreSharedStore.commit, but without committing yet. */
function commit(db: Firestore, ops: WriteOp[]): Promise<void> {
  return buildBatch(ops, {
    serverTimestamp,
    timestampFromMillis: (ms) => Timestamp.fromMillis(ms),
    docRef: (path) => doc(db, path),
    newBatch: () => writeBatch(db),
  }).commit();
}

const DAY = 24 * 60 * 60 * 1000;
const NEW_LIB = 'lib-new-choir-22';
const NEW_INVITE = 'newInviteCodeMnopqrstu2345';
const SRC = '{title: How Great}\n[C]How great is our God';
const SRC2 = '{title: How Great}\n[D]How great is our God, sing with me';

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
        as(STRANGER),
        planCreateLibrary({
          libraryId: NEW_LIB,
          name: 'New Choir',
          uid: STRANGER,
          displayName: 'Stan',
        }),
      ),
    );
    await assertSucceeds(getDoc(doc(as(STRANGER), 'libraries', NEW_LIB)));
  });

  it('owner creates an invite, editor-to-be reads it and joins with the planned batch', async () => {
    await assertSucceeds(
      commit(
        as(OWNER),
        planCreateInvite({
          code: NEW_INVITE,
          libraryId: LIB,
          uid: OWNER,
          expiresAtMs: Date.now() + 7 * DAY,
        }),
      ),
    );
    await assertSucceeds(getDoc(doc(as(STRANGER), 'invites', NEW_INVITE)));
    await assertSucceeds(
      commit(
        as(STRANGER),
        planJoin({ libraryId: LIB, uid: STRANGER, displayName: 'Stan', inviteCode: NEW_INVITE }),
      ),
    );
    await assertSucceeds(getDoc(doc(as(STRANGER), 'libraries', LIB, 'songs', SONG)));
  });

  it('creates a song (v1 + revision 1)', async () => {
    await assertSucceeds(
      commit(
        as(EDITOR),
        planCreateSong({ libraryId: LIB, id: 'song-new-1', source: SRC, uid: EDITOR }),
      ),
    );
  });

  it('edits a song (v2 + revision 2)', async () => {
    await assertSucceeds(
      commit(
        as(EDITOR),
        planUpdateSong({ libraryId: LIB, id: SONG, source: SRC2, baseVersion: 1, uid: EDITOR }),
      ),
    );
  });

  it('soft deletes, restores and restores from history (each a new version)', async () => {
    const db = as(OWNER);
    await assertSucceeds(
      commit(
        db,
        planUpdateSong({
          libraryId: LIB,
          id: SONG,
          source: SRC,
          baseVersion: 1,
          uid: OWNER,
          deleted: true,
        }),
      ),
    );
    await assertSucceeds(
      commit(
        db,
        planUpdateSong({ libraryId: LIB, id: SONG, source: SRC, baseVersion: 2, uid: OWNER }),
      ),
    );
    // restore from history: revision 1 source written as version 4
    await assertSucceeds(
      commit(
        db,
        planUpdateSong({
          libraryId: LIB,
          id: SONG,
          source: '{title: Amazing Grace}\n[G]Amazing grace',
          baseVersion: 3,
          uid: OWNER,
        }),
      ),
    );
  });

  it('creates, updates and soft deletes a playlist', async () => {
    const db = as(EDITOR);
    await assertSucceeds(
      commit(db, planCreatePlaylist({ libraryId: LIB, id: 'pl-new', name: 'Easter', uid: EDITOR })),
    );
    await assertSucceeds(
      commit(
        db,
        planUpdatePlaylist({
          libraryId: LIB,
          id: 'pl-new',
          name: 'Easter 2',
          songIds: [SONG, 'song-x'],
          baseVersion: 1,
          uid: EDITOR,
        }),
      ),
    );
    await assertSucceeds(
      commit(
        db,
        planUpdatePlaylist({
          libraryId: LIB,
          id: PLAYLIST,
          name: 'Sunday',
          songIds: [SONG],
          baseVersion: 1,
          uid: EDITOR,
          deleted: true,
        }),
      ),
    );
  });

  describe('upload chunks', () => {
    const songs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `up-${i}`,
        source: `{title: Upload ${i * 7 + 3}}\n[G]line ${i}`,
      }));

    it('accepts the app chunk size', async () => {
      const [first] = planUpload({
        libraryId: LIB,
        uid: EDITOR,
        songs: songs(UPLOAD_CHUNK),
        chunkSize: UPLOAD_CHUNK,
      });
      await assertSucceeds(commit(as(EDITOR), first ?? []));
    });

    it('accepts the maximum batch (500 operations = 250 songs)', async () => {
      const [first] = planUpload({
        libraryId: LIB,
        uid: EDITOR,
        songs: songs(250),
        chunkSize: 250,
      });
      await assertSucceeds(commit(as(EDITOR), first ?? []));
    });
  });

  it('owner removes a member, editor leaves, owner revokes an invite', async () => {
    await assertSucceeds(commit(as(OWNER), planRemoveMember(LIB, EDITOR)));
    await seed(env);
    await assertSucceeds(commit(as(EDITOR), planRemoveMember(LIB, EDITOR)));
    await assertSucceeds(commit(as(OWNER), planRevokeInvite(VALID_INVITE)));
  });
});

describe('wrong variants of the app plans are rejected', () => {
  const update = (over: Partial<Parameters<typeof planUpdateSong>[0]> = {}) =>
    planUpdateSong({
      libraryId: LIB,
      id: SONG,
      source: SRC2,
      baseVersion: 1,
      uid: EDITOR,
      ...over,
    });

  it('song update without its revision', async () => {
    const ops = update().filter((o) => !o.path.includes('/revisions/'));
    await assertFails(commit(as(EDITOR), ops));
  });

  it('song update with a wrong version (stale base)', async () => {
    await assertFails(commit(as(EDITOR), update({ baseVersion: 4 })));
    await assertFails(commit(as(EDITOR), update({ baseVersion: 0 })));
  });

  it('song update with a forged updatedBy', async () => {
    await assertFails(commit(as(EDITOR), update({ uid: OWNER })));
  });

  it('song and playlist writes by a non-member', async () => {
    await assertFails(commit(as(STRANGER), update({ uid: STRANGER })));
    await assertFails(
      commit(as(STRANGER), planCreateSong({ libraryId: LIB, id: 'x', source: SRC, uid: STRANGER })),
    );
    await assertFails(
      commit(
        as(STRANGER),
        planCreatePlaylist({ libraryId: LIB, id: 'pl-x', name: 'x', uid: STRANGER }),
      ),
    );
  });

  it('join with an expired invite, or without the mirror', async () => {
    const join = (code: string) =>
      planJoin({ libraryId: LIB, uid: STRANGER, displayName: 'Stan', inviteCode: code });
    await assertFails(commit(as(STRANGER), join(EXPIRED_INVITE)));
    await assertFails(commit(as(STRANGER), join(VALID_INVITE).slice(0, 1)));
  });

  it('non-owner creates an invite; editor removes another member', async () => {
    await assertFails(
      commit(
        as(EDITOR),
        planCreateInvite({
          code: NEW_INVITE,
          libraryId: LIB,
          uid: EDITOR,
          expiresAtMs: Date.now() + DAY,
        }),
      ),
    );
    await assertFails(commit(as(EDITOR), planRemoveMember(LIB, OWNER)));
  });

  it('library creation without the owner mirror', async () => {
    const ops = planCreateLibrary({
      libraryId: NEW_LIB,
      name: 'New Choir',
      uid: STRANGER,
      displayName: 'Stan',
    }).filter((o) => !o.path.startsWith('users/'));
    await assertFails(commit(as(STRANGER), ops));
  });
});
