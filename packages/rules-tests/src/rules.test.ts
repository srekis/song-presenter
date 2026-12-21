import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  createEnv,
  EDITOR,
  EXPIRED_INVITE,
  FOREIGN_INVITE,
  inDays,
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

const songRef = (db: Firestore, id = SONG) => doc(db, 'libraries', LIB, 'songs', id);
const revRef = (db: Firestore, version: number, id = SONG) =>
  doc(db, 'libraries', LIB, 'songs', id, 'revisions', String(version));

function songData(
  uid: string,
  version: number,
  source: string,
  extra: Record<string, unknown> = {},
) {
  return {
    source,
    title: 'Song ' + version,
    version,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    deleted: false,
    ...extra,
  };
}
function revData(uid: string, version: number, source: string) {
  return { source, version, updatedAt: serverTimestamp(), updatedBy: uid };
}
async function saveSong(db: Firestore, uid: string, version: number, source: string, id = SONG) {
  const batch = writeBatch(db);
  batch.set(songRef(db, id), songData(uid, version, source));
  batch.set(revRef(db, version, id), revData(uid, version, source));
  await batch.commit();
}

describe('library creation', () => {
  const newLib = 'lib-new-24';
  async function create(
    db: Firestore,
    uid: string,
    withMember: boolean,
    withMirror: boolean,
    role = 'owner',
  ) {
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
    await assertSucceeds(create(as(STRANGER), STRANGER, true, true));
    await assertSucceeds(getDoc(doc(as(STRANGER), 'libraries', newLib)));
  });

  it('denies a library without the member document', async () => {
    await assertFails(create(as(STRANGER), STRANGER, false, true));
  });

  it('denies a library without the membership mirror', async () => {
    await assertFails(create(as(STRANGER), STRANGER, true, false));
  });

  it('denies a library whose ownerUid is somebody else', async () => {
    const db = as(STRANGER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'libraries', newLib), {
      name: 'Choir',
      ownerUid: OWNER,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'libraries', newLib, 'members', STRANGER), {
      role: 'owner',
      displayName: 'x',
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', STRANGER, 'memberships', newLib), {
      libraryId: newLib,
      name: 'Choir',
      role: 'owner',
    });
    await assertFails(batch.commit());
  });

  it('denies creating an owner member document in an existing library', async () => {
    const db = as(STRANGER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'libraries', LIB, 'members', STRANGER), {
      role: 'owner',
      displayName: 'x',
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', STRANGER, 'memberships', LIB), {
      libraryId: LIB,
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
    await assertFails(deleteDoc(doc(as(OWNER), 'libraries', LIB)));
  });
});

describe('library read and update', () => {
  it('lets members read the library and its members', async () => {
    await assertSucceeds(getDoc(doc(as(EDITOR), 'libraries', LIB)));
    await assertSucceeds(getDocs(collection(as(EDITOR), 'libraries', LIB, 'members')));
  });

  it('lets the owner rename the library', async () => {
    await assertSucceeds(updateDoc(doc(as(OWNER), 'libraries', LIB), { name: 'Renamed Band' }));
  });

  it('denies an editor renaming the library', async () => {
    await assertFails(updateDoc(doc(as(EDITOR), 'libraries', LIB), { name: 'Hijacked' }));
  });

  it('denies the owner changing ownerUid', async () => {
    await assertFails(updateDoc(doc(as(OWNER), 'libraries', LIB), { ownerUid: EDITOR }));
  });

  it('denies a non-member reading the library, members, songs and playlists', async () => {
    const db = as(STRANGER);
    await assertFails(getDoc(doc(db, 'libraries', LIB)));
    await assertFails(getDocs(collection(db, 'libraries', LIB, 'members')));
    await assertFails(getDoc(songRef(db)));
    await assertFails(getDocs(collection(db, 'libraries', LIB, 'songs')));
    await assertFails(getDoc(doc(db, 'libraries', LIB, 'playlists', PLAYLIST)));
  });

  it('denies unauthenticated reads', async () => {
    await assertFails(getDoc(doc(anon(), 'libraries', LIB)));
  });
});

describe('joining with an invite', () => {
  async function join(code: string | undefined, role = 'editor', mirrorRole = 'editor', lib = LIB) {
    const db = as(STRANGER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'libraries', lib, 'members', STRANGER), {
      role,
      displayName: 'Sam',
      joinedAt: serverTimestamp(),
      ...(code ? { inviteCode: code } : {}),
    });
    batch.set(doc(db, 'users', STRANGER, 'memberships', lib), {
      libraryId: lib,
      name: 'Library',
      role: mirrorRole,
    });
    await batch.commit();
  }

  it('allows joining as editor with a valid invite', async () => {
    await assertSucceeds(join(VALID_INVITE));
    await assertSucceeds(getDoc(songRef(as(STRANGER))));
  });

  it('denies joining with an expired invite', async () => {
    await assertFails(join(EXPIRED_INVITE));
  });

  it('denies joining with an invite of another library', async () => {
    await assertFails(join(FOREIGN_INVITE));
  });

  it('denies joining with a nonexistent invite', async () => {
    await assertFails(join('doesNotExistCode0123456789ab'));
  });

  it('denies joining without an invite code', async () => {
    await assertFails(join(undefined));
  });

  it('denies joining as owner with a valid invite', async () => {
    await assertFails(join(VALID_INVITE, 'owner', 'owner'));
  });

  it('denies joining without the mirror document', async () => {
    const db = as(STRANGER);
    await assertFails(
      setDoc(doc(db, 'libraries', LIB, 'members', STRANGER), {
        role: 'editor',
        displayName: 'Sam',
        joinedAt: serverTimestamp(),
        inviteCode: VALID_INVITE,
      }),
    );
  });

  it('denies a mirror with a role different from the member document', async () => {
    await assertFails(join(VALID_INVITE, 'editor', 'owner'));
  });

  it('denies adding another user as a member', async () => {
    const db = as(STRANGER);
    await assertFails(
      setDoc(doc(db, 'libraries', LIB, 'members', 'uid-victim-11'), {
        role: 'editor',
        displayName: 'Vic',
        joinedAt: serverTimestamp(),
        inviteCode: VALID_INVITE,
      }),
    );
  });

  it('denies even the owner adding another user directly', async () => {
    await assertFails(
      setDoc(doc(as(OWNER), 'libraries', LIB, 'members', 'uid-friend-12'), {
        role: 'editor',
        displayName: 'Fred',
        joinedAt: serverTimestamp(),
      }),
    );
  });

  it('denies a member promoting themselves', async () => {
    await assertFails(
      updateDoc(doc(as(EDITOR), 'libraries', LIB, 'members', EDITOR), { role: 'owner' }),
    );
  });
});

describe('member removal and membership mirror', () => {
  it('lets the owner remove an editor together with the mirror', async () => {
    const db = as(OWNER);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'libraries', LIB, 'members', EDITOR));
    batch.delete(doc(db, 'users', EDITOR, 'memberships', LIB));
    await assertSucceeds(batch.commit());
  });

  it('lets an editor leave', async () => {
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'libraries', LIB, 'members', EDITOR));
    batch.delete(doc(db, 'users', EDITOR, 'memberships', LIB));
    await assertSucceeds(batch.commit());
  });

  it('denies an editor removing another member', async () => {
    await assertFails(deleteDoc(doc(as(EDITOR), 'libraries', LIB, 'members', OWNER)));
  });

  it('denies the owner removing themselves', async () => {
    await assertFails(deleteDoc(doc(as(OWNER), 'libraries', LIB, 'members', OWNER)));
  });

  it('denies a stranger removing a member', async () => {
    await assertFails(deleteDoc(doc(as(STRANGER), 'libraries', LIB, 'members', EDITOR)));
  });

  it('lets users read only their own mirror', async () => {
    await assertSucceeds(getDocs(collection(as(EDITOR), 'users', EDITOR, 'memberships')));
    await assertFails(getDoc(doc(as(EDITOR), 'users', OWNER, 'memberships', LIB)));
  });

  it('lets the owner rename the mirror of a member', async () => {
    await assertSucceeds(
      updateDoc(doc(as(OWNER), 'users', EDITOR, 'memberships', LIB), { name: 'Renamed Band' }),
    );
  });

  it('denies a user editing their own mirror role', async () => {
    await assertFails(
      updateDoc(doc(as(EDITOR), 'users', EDITOR, 'memberships', LIB), { role: 'owner' }),
    );
  });

  it('denies writing another user mirror', async () => {
    await assertFails(
      setDoc(doc(as(STRANGER), 'users', OWNER, 'memberships', 'lib-evil'), {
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
      setDoc(doc(as(OWNER), 'invites', newCode), {
        libraryId: LIB,
        createdBy: OWNER,
        expiresAt: inDays(7),
      }),
    );
  });

  it('lets the owner delete an invite', async () => {
    await assertSucceeds(deleteDoc(doc(as(OWNER), 'invites', VALID_INVITE)));
  });

  it('allows a signed-in user to get an invite by code', async () => {
    await assertSucceeds(getDoc(doc(as(STRANGER), 'invites', VALID_INVITE)));
  });

  it('denies listing invites', async () => {
    await assertFails(getDocs(collection(as(OWNER), 'invites')));
    await assertFails(getDocs(collection(as(STRANGER), 'invites')));
  });

  it('denies unauthenticated get', async () => {
    await assertFails(getDoc(doc(anon(), 'invites', VALID_INVITE)));
  });

  it('denies invite creation by a non-owner member', async () => {
    await assertFails(
      setDoc(doc(as(EDITOR), 'invites', newCode), {
        libraryId: LIB,
        createdBy: EDITOR,
        expiresAt: inDays(7),
      }),
    );
  });

  it('denies invite creation by a stranger', async () => {
    await assertFails(
      setDoc(doc(as(STRANGER), 'invites', newCode), {
        libraryId: LIB,
        createdBy: STRANGER,
        expiresAt: inDays(7),
      }),
    );
  });

  it('denies an invite expiring in the past', async () => {
    await assertFails(
      setDoc(doc(as(OWNER), 'invites', newCode), {
        libraryId: LIB,
        createdBy: OWNER,
        expiresAt: inDays(-2),
      }),
    );
  });

  it('denies an invite expiring in more than 30 days', async () => {
    await assertFails(
      setDoc(doc(as(OWNER), 'invites', newCode), {
        libraryId: LIB,
        createdBy: OWNER,
        expiresAt: inDays(45),
      }),
    );
  });

  it('denies an invite with a forged createdBy', async () => {
    await assertFails(
      setDoc(doc(as(OWNER), 'invites', newCode), {
        libraryId: LIB,
        createdBy: EDITOR,
        expiresAt: inDays(7),
      }),
    );
  });

  it('denies an invite with a short guessable code', async () => {
    await assertFails(
      setDoc(doc(as(OWNER), 'invites', 'abc123'), {
        libraryId: LIB,
        createdBy: OWNER,
        expiresAt: inDays(7),
      }),
    );
  });

  it('denies updating an invite', async () => {
    await assertFails(
      updateDoc(doc(as(OWNER), 'invites', VALID_INVITE), { expiresAt: inDays(20) }),
    );
  });

  it('denies deleting an invite by a non-owner', async () => {
    await assertFails(deleteDoc(doc(as(EDITOR), 'invites', VALID_INVITE)));
  });
});

describe('songs', () => {
  const newSong = 'song-new-hymn';

  it('lets a member create a song with version 1 and revision 1', async () => {
    await assertSucceeds(saveSong(as(EDITOR), EDITOR, 1, '[C]Hello world', newSong));
  });

  it('lets a member update a song with version + 1 and a matching revision', async () => {
    await assertSucceeds(saveSong(as(EDITOR), EDITOR, 2, '[D]Version two text'));
  });

  it('lets a member soft delete a song as a regular update', async () => {
    const db = as(OWNER);
    const batch = writeBatch(db);
    batch.set(songRef(db), songData(OWNER, 2, 'gone', { deleted: true }));
    batch.set(revRef(db, 2), revData(OWNER, 2, 'gone'));
    await assertSucceeds(batch.commit());
  });

  it('lets a member read songs and revisions', async () => {
    await assertSucceeds(getDoc(songRef(as(EDITOR))));
    await assertSucceeds(getDocs(collection(as(EDITOR), 'libraries', LIB, 'songs')));
    await assertSucceeds(getDoc(revRef(as(EDITOR), 1)));
  });

  it('denies creating a song with a version other than 1', async () => {
    await assertFails(saveSong(as(EDITOR), EDITOR, 3, '[C]x', newSong));
  });

  it('denies creating a song as already deleted', async () => {
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.set(songRef(db, newSong), songData(EDITOR, 1, 'x', { deleted: true }));
    batch.set(revRef(db, 1, newSong), revData(EDITOR, 1, 'x'));
    await assertFails(batch.commit());
  });

  it('denies creating a song without its revision', async () => {
    await assertFails(setDoc(songRef(as(EDITOR), newSong), songData(EDITOR, 1, '[C]x')));
  });

  it('denies updating with a skipped version', async () => {
    await assertFails(saveSong(as(EDITOR), EDITOR, 4, 'skipped'));
  });

  it('denies updating with the same version (stale write)', async () => {
    await assertFails(saveSong(as(EDITOR), EDITOR, 1, 'stale write'));
  });

  it('denies updating without a revision', async () => {
    await assertFails(setDoc(songRef(as(EDITOR)), songData(EDITOR, 2, 'no revision')));
  });

  it('denies updating with a revision containing different source', async () => {
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.set(songRef(db), songData(EDITOR, 2, 'text A'));
    batch.set(revRef(db, 2), revData(EDITOR, 2, 'text B'));
    await assertFails(batch.commit());
  });

  it('denies a forged updatedBy', async () => {
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.set(songRef(db), songData(OWNER, 2, 'forged'));
    batch.set(revRef(db, 2), revData(OWNER, 2, 'forged'));
    await assertFails(batch.commit());
  });

  it('denies a client-supplied updatedAt', async () => {
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.set(songRef(db), songData(EDITOR, 2, 'old', { updatedAt: Timestamp.fromMillis(1000) }));
    batch.set(revRef(db, 2), revData(EDITOR, 2, 'old'));
    await assertFails(batch.commit());
  });

  it('denies an oversized source', async () => {
    await assertFails(saveSong(as(EDITOR), EDITOR, 2, 'x'.repeat(100001)));
  });

  it('allows a source of exactly the maximum size', async () => {
    await assertSucceeds(saveSong(as(EDITOR), EDITOR, 2, 'y'.repeat(100000)));
  });

  it('denies an oversized title and extra fields', async () => {
    const db = as(EDITOR);
    await assertFails(setDoc(songRef(db), songData(EDITOR, 2, 's', { title: 't'.repeat(201) })));
    await assertFails(setDoc(songRef(db), songData(EDITOR, 2, 's', { admin: true })));
  });

  it('denies song writes by a non-member', async () => {
    await assertFails(saveSong(as(STRANGER), STRANGER, 2, 'intruder'));
    await assertFails(saveSong(as(STRANGER), STRANGER, 1, 'intruder', newSong));
  });

  it('denies hard deleting a song', async () => {
    await assertFails(deleteDoc(songRef(as(OWNER))));
  });
});

describe('revisions', () => {
  it('denies updating an existing revision', async () => {
    await assertFails(updateDoc(revRef(as(OWNER), 1), { source: 'rewritten history' }));
  });

  it('denies overwriting an existing revision via a new song version', async () => {
    const db = as(OWNER);
    const batch = writeBatch(db);
    batch.set(revRef(db, 1), revData(OWNER, 1, 'rewritten'));
    batch.set(songRef(db), songData(OWNER, 1, 'rewritten'));
    await assertFails(batch.commit());
  });

  it('denies deleting a revision', async () => {
    await assertFails(deleteDoc(revRef(as(OWNER), 1)));
  });

  it('denies a stray revision without the matching song version', async () => {
    await assertFails(setDoc(revRef(as(EDITOR), 2), revData(EDITOR, 2, 'stray')));
  });

  it('denies a revision whose id does not match its version', async () => {
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.set(songRef(db), songData(EDITOR, 2, 'text'));
    batch.set(
      doc(db, 'libraries', LIB, 'songs', SONG, 'revisions', 'abc'),
      revData(EDITOR, 2, 'text'),
    );
    await assertFails(batch.commit());
  });
});

describe('live sessions', () => {
  const sessionRef = (db: Firestore, id = 'main') => doc(db, 'libraries', LIB, 'sessions', id);
  const sessionData = (uid: string, active = true) => ({
    leaderUid: uid,
    leaderName: 'Pepa',
    songId: SONG,
    playlistId: null,
    transpose: 0,
    updatedAt: serverTimestamp(),
    active,
  });

  it('allows a member to start and update own active session', async () => {
    await assertSucceeds(setDoc(sessionRef(as(OWNER)), sessionData(OWNER, true)));
    await assertSucceeds(
      setDoc(sessionRef(as(OWNER)), { ...sessionData(OWNER, true), transpose: 2, songId: 'other' }),
    );
  });

  it('allows the leader to stop their session', async () => {
    await assertSucceeds(setDoc(sessionRef(as(OWNER)), sessionData(OWNER, true)));
    await assertSucceeds(
      setDoc(sessionRef(as(OWNER)), {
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
    await assertSucceeds(setDoc(sessionRef(as(OWNER)), sessionData(OWNER, true)));
    await assertFails(setDoc(sessionRef(as(EDITOR)), sessionData(EDITOR, true)));
  });

  it('allows owner to stop an abandoned active session', async () => {
    await assertSucceeds(setDoc(sessionRef(as(EDITOR)), sessionData(EDITOR, true)));
    await assertSucceeds(
      setDoc(sessionRef(as(OWNER)), {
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
    await assertFails(getDoc(sessionRef(as(STRANGER))));
    await assertFails(setDoc(sessionRef(as(STRANGER)), sessionData(STRANGER, true)));
  });
});

describe('playlists', () => {
  const playlistRef = (db: Firestore, id = PLAYLIST) => doc(db, 'libraries', LIB, 'playlists', id);
  const data = (uid: string, version: number, extra: Record<string, unknown> = {}) => ({
    name: 'Evening',
    songIds: [SONG, 'song-b'],
    version,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    deleted: false,
    ...extra,
  });

  it('lets a member create a playlist with version 1', async () => {
    await assertSucceeds(setDoc(playlistRef(as(EDITOR), 'pl-new'), data(EDITOR, 1)));
  });

  it('lets a member update with version + 1', async () => {
    await assertSucceeds(setDoc(playlistRef(as(EDITOR)), data(EDITOR, 2)));
  });

  it('lets a member soft delete a playlist', async () => {
    await assertSucceeds(setDoc(playlistRef(as(OWNER)), data(OWNER, 2, { deleted: true })));
  });

  it('denies creating with a version other than 1', async () => {
    await assertFails(setDoc(playlistRef(as(EDITOR), 'pl-new'), data(EDITOR, 2)));
  });

  it('denies updating with a wrong version', async () => {
    await assertFails(setDoc(playlistRef(as(EDITOR)), data(EDITOR, 1)));
    await assertFails(setDoc(playlistRef(as(EDITOR)), data(EDITOR, 5)));
  });

  it('denies more than 500 songs', async () => {
    const songIds = Array.from({ length: 501 }, (_, i) => 's' + i);
    await assertFails(setDoc(playlistRef(as(EDITOR)), data(EDITOR, 2, { songIds })));
  });

  it('denies a song id list with an excessive total length', async () => {
    // Element types cannot be checked in rules (join() coerces numbers), the total size is bounded instead.
    const songIds = Array.from({ length: 400 }, (_, i) => `${i}-`.padEnd(100, 'x'));
    await assertFails(setDoc(playlistRef(as(EDITOR)), data(EDITOR, 2, { songIds })));
  });

  it('denies a forged updatedBy', async () => {
    await assertFails(setDoc(playlistRef(as(EDITOR)), data(OWNER, 2)));
  });

  it('denies writes by a non-member', async () => {
    await assertFails(setDoc(playlistRef(as(STRANGER)), data(STRANGER, 2)));
  });

  it('denies hard deleting a playlist', async () => {
    await assertFails(deleteDoc(playlistRef(as(OWNER))));
  });
});

describe('default deny', () => {
  it('denies unknown collections', async () => {
    await assertFails(setDoc(doc(as(OWNER), 'misc', 'x'), { a: 1 }));
    await assertFails(getDoc(doc(as(OWNER), 'misc', 'x')));
  });
});
