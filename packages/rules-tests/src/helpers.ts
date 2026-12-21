import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp } from 'firebase/firestore';

export const LIB = 'lib-band-7';
export const OWNER = 'uid-owner-41';
export const EDITOR = 'uid-editor-58';
export const STRANGER = 'uid-stranger-93';
export const SONG = 'song-amazing-grace';
export const PLAYLIST = 'playlist-sunday';
export const VALID_INVITE = 'inviteCodeAbcdef1234567890xyz';
export const EXPIRED_INVITE = 'expiredCodeQwerty0987654321z';
export const FOREIGN_INVITE = 'foreignCodeZxcvbn1357924680k';

export async function createEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: 'song-presenter-rules-test',
    firestore: {
      rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8'),
    },
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const inDays = (days: number) => Timestamp.fromMillis(Date.now() + days * DAY_MS);

/** Seeds a library with an owner, an editor, one song (v1 + revision 1), one playlist and invites. */
export async function seed(env: RulesTestEnvironment): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();
    await setDoc(doc(db, 'libraries', LIB), {
      name: 'Garage Band',
      ownerUid: OWNER,
      createdAt: now,
    });
    await setDoc(doc(db, 'libraries', LIB, 'members', OWNER), {
      role: 'owner',
      displayName: 'Olga',
      joinedAt: now,
    });
    await setDoc(doc(db, 'libraries', LIB, 'members', EDITOR), {
      role: 'editor',
      displayName: 'Eda',
      joinedAt: now,
      inviteCode: VALID_INVITE,
    });
    await setDoc(doc(db, 'users', OWNER, 'memberships', LIB), {
      libraryId: LIB,
      name: 'Garage Band',
      role: 'owner',
    });
    await setDoc(doc(db, 'users', EDITOR, 'memberships', LIB), {
      libraryId: LIB,
      name: 'Garage Band',
      role: 'editor',
    });
    await setDoc(doc(db, 'libraries', LIB, 'songs', SONG), {
      source: '{title: Amazing Grace}\n[G]Amazing grace',
      title: 'Amazing Grace',
      version: 1,
      updatedAt: now,
      updatedBy: OWNER,
      deleted: false,
    });
    await setDoc(doc(db, 'libraries', LIB, 'songs', SONG, 'revisions', '1'), {
      source: '{title: Amazing Grace}\n[G]Amazing grace',
      version: 1,
      updatedAt: now,
      updatedBy: OWNER,
    });
    await setDoc(doc(db, 'libraries', LIB, 'playlists', PLAYLIST), {
      name: 'Sunday',
      songIds: [SONG],
      version: 1,
      updatedAt: now,
      updatedBy: OWNER,
      deleted: false,
    });
    await setDoc(doc(db, 'invites', VALID_INVITE), {
      libraryId: LIB,
      createdBy: OWNER,
      expiresAt: inDays(5),
    });
    await setDoc(doc(db, 'invites', EXPIRED_INVITE), {
      libraryId: LIB,
      createdBy: OWNER,
      expiresAt: inDays(-1),
    });
    await setDoc(doc(db, 'invites', FOREIGN_INVITE), {
      libraryId: 'other-library',
      createdBy: 'someone',
      expiresAt: inDays(3),
    });
  });
}
