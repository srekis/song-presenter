import {describeSong} from '../song-utils';

/** Marker for `serverTimestamp()`; the Firestore store translates it. */
export const ServerTimestamp = {$serverTimestamp: true} as const;
/** Explicit timestamp (ms since epoch); translated to a Firestore Timestamp. */
export interface TimestampValue {
    $timestamp: number;
}
export type WriteValue = string | number | boolean | null | Array<string> | typeof ServerTimestamp | TimestampValue | undefined;

/** One document write. `set` replaces the whole document (create or update, as the rules see it). */
export type WriteOp = {type: 'set'; path: string; data: Record<string, WriteValue>} | {type: 'delete'; path: string};

export const MaxBatchOps = 500;
export const MaxSource = 100_000;
export const MaxTitle = 200;
export const MaxName = 100;
export const MaxPlaylistSongs = 500;
/** Mirror name written at join time; the real name is resolved from the library document. */
export const PlaceholderLibraryName = 'Sdílená knihovna';

export type Role = 'owner' | 'editor';

export class PlanError extends Error {}

function clip(text: string, max: number): string {
    return text.trim().slice(0, max);
}

function songFields(source: string, fallbackTitle: string): {title: string; subtitle?: string} {
    if (source.length > MaxSource) {
        throw new PlanError('Píseň je příliš dlouhá.');
    }
    const {title, subtitle} = describeSong(source, fallbackTitle);
    return {
        title: clip(title, MaxTitle),
        subtitle: subtitle ? clip(subtitle, MaxTitle) : undefined,
    };
}

const lib = (libraryId: string) => `libraries/${libraryId}`;
const songPath = (libraryId: string, id: string) => `${lib(libraryId)}/songs/${id}`;
const membership = (uid: string, libraryId: string) => `users/${uid}/memberships/${libraryId}`;

export function planCreateLibrary(p: {libraryId: string; name: string; uid: string; displayName: string}): Array<WriteOp> {
    const name = clip(p.name, MaxName);
    if (!name) {
        throw new PlanError('Název knihovny nesmí být prázdný.');
    }
    return [
        {
            type: 'set',
            path: lib(p.libraryId),
            data: {name, ownerUid: p.uid, createdAt: ServerTimestamp},
        },
        {
            type: 'set',
            path: `${lib(p.libraryId)}/members/${p.uid}`,
            data: {
                role: 'owner',
                displayName: clip(p.displayName, MaxName),
                joinedAt: ServerTimestamp,
            },
        },
        {
            type: 'set',
            path: membership(p.uid, p.libraryId),
            data: {libraryId: p.libraryId, name, role: 'owner'},
        },
    ];
}

export function planJoin(p: {libraryId: string; uid: string; displayName: string; inviteCode: string}): Array<WriteOp> {
    return [
        {
            type: 'set',
            path: `${lib(p.libraryId)}/members/${p.uid}`,
            data: {
                role: 'editor',
                displayName: clip(p.displayName, MaxName),
                joinedAt: ServerTimestamp,
                inviteCode: p.inviteCode,
            },
        },
        {
            type: 'set',
            path: membership(p.uid, p.libraryId),
            data: {libraryId: p.libraryId, name: PlaceholderLibraryName, role: 'editor'},
        },
    ];
}

function songWrites(
    libraryId: string,
    p: {id: string; source: string; version: number; uid: string; deleted: boolean; fallbackTitle: string},
): Array<WriteOp> {
    const {id, source, version, uid, deleted, fallbackTitle} = p;
    return [
        {
            type: 'set',
            path: songPath(libraryId, id),
            data: {
                source,
                ...songFields(source, fallbackTitle),
                version,
                updatedAt: ServerTimestamp,
                updatedBy: uid,
                deleted,
            },
        },
        {
            type: 'set',
            path: `${songPath(libraryId, id)}/revisions/${version}`,
            data: {source, version, updatedAt: ServerTimestamp, updatedBy: uid},
        },
    ];
}

/** New song: version 1 plus its first revision. */
export function planCreateSong(p: {libraryId: string; id: string; source: string; uid: string; fallbackTitle?: string}): Array<WriteOp> {
    return songWrites(p.libraryId, {
        id: p.id,
        source: p.source,
        version: 1,
        uid: p.uid,
        deleted: false,
        fallbackTitle: p.fallbackTitle ?? '',
    });
}

/** Save, soft delete (`deleted: true`) or restore: always version = base + 1 and a revision. */
export function planUpdateSong(p: {
    libraryId: string;
    id: string;
    source: string;
    baseVersion: number;
    uid: string;
    deleted?: boolean;
    fallbackTitle?: string;
}): Array<WriteOp> {
    return songWrites(p.libraryId, {
        id: p.id,
        source: p.source,
        version: p.baseVersion + 1,
        uid: p.uid,
        deleted: p.deleted ?? false,
        fallbackTitle: p.fallbackTitle ?? '',
    });
}

function playlistWrite(
    libraryId: string,
    p: {
        id: string;
        name: string;
        songIds: Array<string>;
        version: number;
        uid: string;
        deleted: boolean;
    },
): WriteOp {
    const name = clip(p.name, MaxName);
    if (!name) {
        throw new PlanError('Název playlistu nesmí být prázdný.');
    }
    if (p.songIds.length > MaxPlaylistSongs) {
        throw new PlanError('Playlist je příliš dlouhý.');
    }
    return {
        type: 'set',
        path: `${lib(libraryId)}/playlists/${p.id}`,
        data: {
            name,
            songIds: p.songIds,
            version: p.version,
            updatedAt: ServerTimestamp,
            updatedBy: p.uid,
            deleted: p.deleted,
        },
    };
}

export function planCreatePlaylist(p: {libraryId: string; id: string; name: string; uid: string; songIds?: Array<string>}): Array<WriteOp> {
    return [
        playlistWrite(p.libraryId, {
            id: p.id,
            name: p.name,
            songIds: p.songIds ?? [],
            version: 1,
            uid: p.uid,
            deleted: false,
        }),
    ];
}

export function planUpdatePlaylist(p: {
    libraryId: string;
    id: string;
    name: string;
    songIds: Array<string>;
    baseVersion: number;
    uid: string;
    deleted?: boolean;
}): Array<WriteOp> {
    return [
        playlistWrite(p.libraryId, {
            id: p.id,
            name: p.name,
            songIds: p.songIds,
            version: p.baseVersion + 1,
            uid: p.uid,
            deleted: p.deleted ?? false,
        }),
    ];
}

export function planCreateInvite(p: {code: string; libraryId: string; uid: string; expiresAtMs: number}): Array<WriteOp> {
    return [
        {
            type: 'set',
            path: `invites/${p.code}`,
            data: {libraryId: p.libraryId, createdBy: p.uid, expiresAt: {$timestamp: p.expiresAtMs}},
        },
    ];
}

export function planRevokeInvite(code: string): Array<WriteOp> {
    return [{type: 'delete', path: `invites/${code}`}];
}

/** Owner removes a member, or a member leaves: member document plus the mirror, in one batch. */
export function planRemoveMember(libraryId: string, uid: string): Array<WriteOp> {
    return [
        {type: 'delete', path: `${lib(libraryId)}/members/${uid}`},
        {type: 'delete', path: membership(uid, libraryId)},
    ];
}

/** Creates many songs, splitting into batches that respect the 500-operation limit. */

export interface SessionState {
    songId: string | null;
    playlistId?: string | null;
    transpose: number;
}

export function planLeadSession(p: {
    libraryId: string;
    sessionId: string;
    uid: string;
    displayName: string;
    state: SessionState;
}): Array<WriteOp> {
    return [
        {
            type: 'set',
            path: `${lib(p.libraryId)}/sessions/${p.sessionId}`,
            data: {
                leaderUid: p.uid,
                leaderName: clip(p.displayName, MaxName) || 'Vedoucí',
                songId: p.state.songId,
                playlistId: p.state.playlistId ?? null,
                transpose: Math.trunc(p.state.transpose),
                updatedAt: ServerTimestamp,
                active: true,
            },
        },
    ];
}

export function planUpdateSession(p: {
    libraryId: string;
    sessionId: string;
    uid: string;
    displayName: string;
    state: SessionState;
}): Array<WriteOp> {
    // same shape as lead; rules only require leaderUid == auth.uid and active true
    return planLeadSession(p);
}

export function planStopSession(p: {libraryId: string; sessionId: string}): Array<WriteOp> {
    return [
        {
            type: 'set',
            path: `${lib(p.libraryId)}/sessions/${p.sessionId}`,
            data: {
                leaderUid: '',
                leaderName: '',
                songId: null,
                playlistId: null,
                transpose: 0,
                updatedAt: ServerTimestamp,
                active: false,
            },
        },
    ];
}
export function planUpload(p: {
    libraryId: string;
    uid: string;
    songs: Array<{id: string; source: string; fallbackTitle?: string}>;
    chunkSize: number;
}): Array<Array<WriteOp>> {
    const batches: Array<Array<WriteOp>> = [];
    for (let i = 0; i < p.songs.length; i += p.chunkSize) {
        batches.push(p.songs.slice(i, i + p.chunkSize).flatMap((s) => planCreateSong({libraryId: p.libraryId, uid: p.uid, ...s})));
    }
    return batches;
}
