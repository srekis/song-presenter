import {InjectionToken} from '@angular/core';
import type {Role, WriteOp} from './write-plans';

export type Unsubscribe = () => void;

export interface RemoteSong {
    id: string;
    source: string;
    title: string;
    subtitle?: string;
    version: number;
    updatedBy: string;
    updatedAtMs: number | null;
    deleted: boolean;
    /** Local write not yet acknowledged by the server. */
    pending: boolean;
}

export interface RemotePlaylist {
    id: string;
    name: string;
    songIds: Array<string>;
    version: number;
    deleted: boolean;
    pending: boolean;
}

export interface RemoteMember {
    uid: string;
    role: Role;
    displayName: string;
}

export interface RemoteRevision {
    version: number;
    source: string;
    updatedBy: string;
    updatedAtMs: number | null;
}

export interface RemoteMembership {
    libraryId: string;
    name: string;
    role: Role;
}

export interface RemoteInvite {
    libraryId: string;
    expiresAtMs: number | null;
}

export interface RemoteSession {
    /** Session document id (leader uid for per-user sessions). */
    id: string;
    leaderUid: string;
    leaderName: string;
    songId: string | null;
    playlistId: string | null;
    transpose: number;
    updatedAtMs: number | null;
    active: boolean;
}

/** Thin interface over the Firestore calls the app needs; tests use an in-memory fake. */
export abstract class SharedStore {
    /** Writes all operations atomically (one batch). Resolves once the server acknowledged them. */
    public abstract commit(ops: Array<WriteOp>): Promise<void>;
    /** Single read of an invite; null when it does not exist. */
    public abstract getInvite(code: string): Promise<RemoteInvite | null>;
    public abstract getSongFromServer(libraryId: string, songId: string): Promise<RemoteSong | null>;
    public abstract getRevisions(libraryId: string, songId: string): Promise<Array<RemoteRevision>>;
    public abstract waitForPendingWrites(): Promise<void>;
    public abstract watchMemberships(uid: string, next: (list: Array<RemoteMembership>) => void, error: (e: unknown) => void): Unsubscribe;
    public abstract watchLibrary(libraryId: string, next: (name: string | null) => void, error: (e: unknown) => void): Unsubscribe;
    public abstract watchMembers(libraryId: string, next: (list: Array<RemoteMember>) => void, error: (e: unknown) => void): Unsubscribe;
    public abstract watchSongs(
        libraryId: string,
        next: (songs: Array<RemoteSong>, fromCache: boolean) => void,
        error: (e: unknown) => void,
    ): Unsubscribe;
    public abstract watchPlaylists(
        libraryId: string,
        next: (playlists: Array<RemotePlaylist>) => void,
        error: (e: unknown) => void,
    ): Unsubscribe;
    public abstract watchSessions(
        libraryId: string,
        next: (sessions: Array<RemoteSession>) => void,
        error: (e: unknown) => void,
    ): Unsubscribe;
}

/** Creates the (lazily loaded) real store; tests provide a fake. */
export const SharedStoreFactory = new InjectionToken<() => Promise<SharedStore>>('SharedStoreFactory', {
    providedIn: 'root',
    factory: () => async () => (await import('./firestore-store')).createFirestoreStore(),
});
