import {readFileSync} from 'node:fs';
import {initializeTestEnvironment, type RulesTestEnvironment} from '@firebase/rules-unit-testing';
import {doc, setDoc, Timestamp} from 'firebase/firestore';

export const Lib = 'lib-band-7';
export const Owner = 'uid-owner-41';
export const Editor = 'uid-editor-58';
export const Stranger = 'uid-stranger-93';
export const Song = 'song-amazing-grace';
export const Playlist = 'playlist-sunday';
export const ValidInvite = 'inviteCodeAbcdef1234567890xyz';
export const ExpiredInvite = 'expiredCodeQwerty0987654321z';
export const ForeignInvite = 'foreignCodeZxcvbn1357924680k';

export async function createEnv(): Promise<RulesTestEnvironment> {
    return initializeTestEnvironment({
        projectId: 'song-presenter-rules-test',
        firestore: {
            rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8'),
        },
    });
}

const DayMs = 24 * 60 * 60 * 1000;
export const inDays = (days: number) => Timestamp.fromMillis(Date.now() + days * DayMs);

/** Seeds a library with an owner, an editor, one song (v1 + revision 1), one playlist and invites. */
export async function seed(env: RulesTestEnvironment): Promise<void> {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const now = Timestamp.now();
        await setDoc(doc(db, 'libraries', Lib), {
            name: 'Garage Band',
            ownerUid: Owner,
            createdAt: now,
        });
        await setDoc(doc(db, 'libraries', Lib, 'members', Owner), {
            role: 'owner',
            displayName: 'Olga',
            joinedAt: now,
        });
        await setDoc(doc(db, 'libraries', Lib, 'members', Editor), {
            role: 'editor',
            displayName: 'Eda',
            joinedAt: now,
            inviteCode: ValidInvite,
        });
        await setDoc(doc(db, 'users', Owner, 'memberships', Lib), {
            libraryId: Lib,
            name: 'Garage Band',
            role: 'owner',
        });
        await setDoc(doc(db, 'users', Editor, 'memberships', Lib), {
            libraryId: Lib,
            name: 'Garage Band',
            role: 'editor',
        });
        await setDoc(doc(db, 'libraries', Lib, 'songs', Song), {
            source: '{title: Amazing Grace}\n[G]Amazing grace',
            title: 'Amazing Grace',
            version: 1,
            updatedAt: now,
            updatedBy: Owner,
            deleted: false,
        });
        await setDoc(doc(db, 'libraries', Lib, 'songs', Song, 'revisions', '1'), {
            source: '{title: Amazing Grace}\n[G]Amazing grace',
            version: 1,
            updatedAt: now,
            updatedBy: Owner,
        });
        await setDoc(doc(db, 'libraries', Lib, 'playlists', Playlist), {
            name: 'Sunday',
            songIds: [Song],
            version: 1,
            updatedAt: now,
            updatedBy: Owner,
            deleted: false,
        });
        await setDoc(doc(db, 'invites', ValidInvite), {
            libraryId: Lib,
            createdBy: Owner,
            expiresAt: inDays(5),
        });
        await setDoc(doc(db, 'invites', ExpiredInvite), {
            libraryId: Lib,
            createdBy: Owner,
            expiresAt: inDays(-1),
        });
        await setDoc(doc(db, 'invites', ForeignInvite), {
            libraryId: 'other-library',
            createdBy: 'someone',
            expiresAt: inDays(3),
        });
    });
}
