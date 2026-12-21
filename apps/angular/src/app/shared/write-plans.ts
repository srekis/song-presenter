import { describeSong } from '../song-utils';

/** Marker for `serverTimestamp()`; the Firestore store translates it. */
export const SERVER_TIMESTAMP = { $serverTimestamp: true } as const;
/** Explicit timestamp (ms since epoch); translated to a Firestore Timestamp. */
export interface TimestampValue {
  $timestamp: number;
}
export type WriteValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | typeof SERVER_TIMESTAMP
  | TimestampValue
  | undefined;

/** One document write. `set` replaces the whole document (create or update, as the rules see it). */
export type WriteOp =
  | { type: 'set'; path: string; data: Record<string, WriteValue> }
  | { type: 'delete'; path: string };

export const MAX_BATCH_OPS = 500;
export const MAX_SOURCE = 100_000;
export const MAX_TITLE = 200;
export const MAX_NAME = 100;
export const MAX_PLAYLIST_SONGS = 500;
/** Mirror name written at join time; the real name is resolved from the library document. */
export const PLACEHOLDER_LIBRARY_NAME = 'Sdílená knihovna';

export type Role = 'owner' | 'editor';

export class PlanError extends Error {}

function clip(text: string, max: number): string {
  return text.trim().slice(0, max);
}

function songFields(source: string, fallbackTitle: string): { title: string; subtitle?: string } {
  if (source.length > MAX_SOURCE) throw new PlanError('Píseň je příliš dlouhá.');
  const { title, subtitle } = describeSong(source, fallbackTitle);
  return {
    title: clip(title, MAX_TITLE),
    subtitle: subtitle ? clip(subtitle, MAX_TITLE) : undefined,
  };
}

const lib = (libraryId: string) => `libraries/${libraryId}`;
const songPath = (libraryId: string, id: string) => `${lib(libraryId)}/songs/${id}`;
const membership = (uid: string, libraryId: string) => `users/${uid}/memberships/${libraryId}`;

export function planCreateLibrary(p: {
  libraryId: string;
  name: string;
  uid: string;
  displayName: string;
}): WriteOp[] {
  const name = clip(p.name, MAX_NAME);
  if (!name) throw new PlanError('Název knihovny nesmí být prázdný.');
  return [
    {
      type: 'set',
      path: lib(p.libraryId),
      data: { name, ownerUid: p.uid, createdAt: SERVER_TIMESTAMP },
    },
    {
      type: 'set',
      path: `${lib(p.libraryId)}/members/${p.uid}`,
      data: {
        role: 'owner',
        displayName: clip(p.displayName, MAX_NAME),
        joinedAt: SERVER_TIMESTAMP,
      },
    },
    {
      type: 'set',
      path: membership(p.uid, p.libraryId),
      data: { libraryId: p.libraryId, name, role: 'owner' },
    },
  ];
}

export function planJoin(p: {
  libraryId: string;
  uid: string;
  displayName: string;
  inviteCode: string;
}): WriteOp[] {
  return [
    {
      type: 'set',
      path: `${lib(p.libraryId)}/members/${p.uid}`,
      data: {
        role: 'editor',
        displayName: clip(p.displayName, MAX_NAME),
        joinedAt: SERVER_TIMESTAMP,
        inviteCode: p.inviteCode,
      },
    },
    {
      type: 'set',
      path: membership(p.uid, p.libraryId),
      data: { libraryId: p.libraryId, name: PLACEHOLDER_LIBRARY_NAME, role: 'editor' },
    },
  ];
}

function songWrites(
  libraryId: string,
  id: string,
  source: string,
  version: number,
  uid: string,
  deleted: boolean,
  fallbackTitle: string,
): WriteOp[] {
  return [
    {
      type: 'set',
      path: songPath(libraryId, id),
      data: {
        source,
        ...songFields(source, fallbackTitle),
        version,
        updatedAt: SERVER_TIMESTAMP,
        updatedBy: uid,
        deleted,
      },
    },
    {
      type: 'set',
      path: `${songPath(libraryId, id)}/revisions/${version}`,
      data: { source, version, updatedAt: SERVER_TIMESTAMP, updatedBy: uid },
    },
  ];
}

/** New song: version 1 plus its first revision. */
export function planCreateSong(p: {
  libraryId: string;
  id: string;
  source: string;
  uid: string;
  fallbackTitle?: string;
}): WriteOp[] {
  return songWrites(p.libraryId, p.id, p.source, 1, p.uid, false, p.fallbackTitle ?? '');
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
}): WriteOp[] {
  return songWrites(
    p.libraryId,
    p.id,
    p.source,
    p.baseVersion + 1,
    p.uid,
    p.deleted ?? false,
    p.fallbackTitle ?? '',
  );
}

function playlistWrite(
  libraryId: string,
  p: {
    id: string;
    name: string;
    songIds: string[];
    version: number;
    uid: string;
    deleted: boolean;
  },
): WriteOp {
  const name = clip(p.name, MAX_NAME);
  if (!name) throw new PlanError('Název playlistu nesmí být prázdný.');
  if (p.songIds.length > MAX_PLAYLIST_SONGS) throw new PlanError('Playlist je příliš dlouhý.');
  return {
    type: 'set',
    path: `${lib(libraryId)}/playlists/${p.id}`,
    data: {
      name,
      songIds: p.songIds,
      version: p.version,
      updatedAt: SERVER_TIMESTAMP,
      updatedBy: p.uid,
      deleted: p.deleted,
    },
  };
}

export function planCreatePlaylist(p: {
  libraryId: string;
  id: string;
  name: string;
  uid: string;
  songIds?: string[];
}): WriteOp[] {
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
  songIds: string[];
  baseVersion: number;
  uid: string;
  deleted?: boolean;
}): WriteOp[] {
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

export function planCreateInvite(p: {
  code: string;
  libraryId: string;
  uid: string;
  expiresAtMs: number;
}): WriteOp[] {
  return [
    {
      type: 'set',
      path: `invites/${p.code}`,
      data: { libraryId: p.libraryId, createdBy: p.uid, expiresAt: { $timestamp: p.expiresAtMs } },
    },
  ];
}

export function planRevokeInvite(code: string): WriteOp[] {
  return [{ type: 'delete', path: `invites/${code}` }];
}

/** Owner removes a member, or a member leaves: member document plus the mirror, in one batch. */
export function planRemoveMember(libraryId: string, uid: string): WriteOp[] {
  return [
    { type: 'delete', path: `${lib(libraryId)}/members/${uid}` },
    { type: 'delete', path: membership(uid, libraryId) },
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
}): WriteOp[] {
  return [
    {
      type: 'set',
      path: `${lib(p.libraryId)}/sessions/${p.sessionId}`,
      data: {
        leaderUid: p.uid,
        leaderName: clip(p.displayName, MAX_NAME) || 'Vedoucí',
        songId: p.state.songId,
        playlistId: p.state.playlistId ?? null,
        transpose: Math.trunc(p.state.transpose),
        updatedAt: SERVER_TIMESTAMP,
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
}): WriteOp[] {
  // same shape as lead; rules only require leaderUid == auth.uid and active true
  return planLeadSession(p);
}

export function planStopSession(p: { libraryId: string; sessionId: string }): WriteOp[] {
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
        updatedAt: SERVER_TIMESTAMP,
        active: false,
      },
    },
  ];
}
export function planUpload(p: {
  libraryId: string;
  uid: string;
  songs: { id: string; source: string; fallbackTitle?: string }[];
  chunkSize: number;
}): WriteOp[][] {
  const batches: WriteOp[][] = [];
  for (let i = 0; i < p.songs.length; i += p.chunkSize) {
    batches.push(
      p.songs
        .slice(i, i + p.chunkSize)
        .flatMap((s) => planCreateSong({ libraryId: p.libraryId, uid: p.uid, ...s })),
    );
  }
  return batches;
}
