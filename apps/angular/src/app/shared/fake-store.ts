import {
    type RemoteInvite,
    type RemoteMember,
    type RemoteMembership,
    type RemotePlaylist,
    type RemoteRevision,
    type RemoteSong,
    SharedStore,
    type Unsubscribe,
} from './shared-store';
import type {Role, WriteOp, WriteValue} from './write-plans';

type Doc = Record<string, unknown>;

/** In-memory SharedStore for tests; emulates the version rule, offline mode and other users' edits. */
export class FakeSharedStore extends SharedStore {
    public readonly docs = new Map<string, Doc>();
    public readonly commits: Array<Array<WriteOp>> = [];
    /** While offline, commits apply locally (pending) and resolve only after `goOnline()`. */
    public offline = false;
    public fromCache = false;
    /** Rejects the next commit with this error. */
    public rejectNext: unknown = null;
    private clock = 1000;
    private readonly pendingPaths = new Set<string>();
    private readonly deferred: Array<() => void> = [];
    private readonly listeners = new Set<() => void>();

    public override commit(ops: Array<WriteOp>): Promise<void> {
        this.commits.push(ops);
        if (this.rejectNext) {
            const error = this.rejectNext;
            this.rejectNext = null;
            return Promise.reject(error);
        }
        for (const op of ops) {
            if (op.type === 'set' && /^libraries\/[^/]+\/songs\/[^/]+$/.test(op.path)) {
                const existing = this.docs.get(op.path);
                const version = op.data['version'];
                if (existing && version !== (existing['version'] as number) + 1) {
                    return Promise.reject({code: 'permission-denied'});
                }
            }
        }
        for (const op of ops) {
            if (op.type === 'delete') {
                this.docs.delete(op.path);
            } else {
                this.docs.set(op.path, this.resolve(op.data));
            }
            if (this.offline) {
                this.pendingPaths.add(op.path);
            }
        }
        this.notify();
        if (!this.offline) {
            return Promise.resolve();
        }
        return new Promise((resolve) => this.deferred.push(resolve));
    }

    public goOnline(): void {
        this.offline = false;
        this.fromCache = false;
        this.pendingPaths.clear();
        for (const resolve of this.deferred.splice(0)) {
            resolve();
        }
        this.notify();
    }

    public goOffline(): void {
        this.offline = true;
        this.fromCache = true;
        this.notify();
    }

    /** Another user saves a song (bumps the version). */
    public remoteEdit(libraryId: string, songId: string, source: string, uid = 'other', notify = true): void {
        const path = `libraries/${libraryId}/songs/${songId}`;
        const existing = this.docs.get(path);
        const version = ((existing?.['version'] as number | undefined) ?? 0) + 1;
        this.docs.set(path, {
            ...existing,
            source,
            title: source.match(/\{title:\s*([^}]*)\}/)?.[1]?.trim() ?? 'T',
            version,
            updatedBy: uid,
            updatedAt: this.clock++,
            deleted: false,
        });
        this.docs.set(`${path}/revisions/${version}`, {
            source,
            version,
            updatedBy: uid,
            updatedAt: this.clock++,
        });
        if (notify) {
            this.notify();
        }
    }

    public songDoc(libraryId: string, songId: string): Doc | undefined {
        return this.docs.get(`libraries/${libraryId}/songs/${songId}`);
    }

    public override getInvite(code: string): Promise<RemoteInvite | null> {
        const d = this.docs.get(`invites/${code}`);
        return Promise.resolve(d ? {libraryId: d['libraryId'] as string, expiresAtMs: d['expiresAt'] as number} : null);
    }

    public override getSongFromServer(libraryId: string, songId: string): Promise<RemoteSong | null> {
        const path = `libraries/${libraryId}/songs/${songId}`;
        const d = this.docs.get(path);
        return Promise.resolve(d ? this.toSong(path, d, false) : null);
    }

    public override getRevisions(libraryId: string, songId: string): Promise<Array<RemoteRevision>> {
        const prefix = `libraries/${libraryId}/songs/${songId}/revisions/`;
        return Promise.resolve(
            [...this.docs]
                .filter(([path]) => path.startsWith(prefix))
                .map(([, d]) => ({
                    version: d['version'] as number,
                    source: d['source'] as string,
                    updatedBy: d['updatedBy'] as string,
                    updatedAtMs: (d['updatedAt'] as number) ?? null,
                }))
                .sort((a, b) => b.version - a.version),
        );
    }

    public override waitForPendingWrites(): Promise<void> {
        return Promise.resolve();
    }

    public override watchMemberships(uid: string, next: (list: Array<RemoteMembership>) => void): Unsubscribe {
        return this.watch(() =>
            next(
                this.children(`users/${uid}/memberships`).map(([id, d]) => ({
                    libraryId: id,
                    name: d['name'] as string,
                    role: d['role'] as Role,
                })),
            ),
        );
    }

    public override watchLibrary(libraryId: string, next: (name: string | null) => void): Unsubscribe {
        return this.watch(() => next((this.docs.get(`libraries/${libraryId}`)?.['name'] as string | undefined) ?? null));
    }

    public override watchMembers(libraryId: string, next: (list: Array<RemoteMember>) => void): Unsubscribe {
        return this.watch(() =>
            next(
                this.children(`libraries/${libraryId}/members`).map(([uid, d]) => ({
                    uid,
                    role: d['role'] as Role,
                    displayName: d['displayName'] as string,
                })),
            ),
        );
    }

    public override watchSongs(libraryId: string, next: (songs: Array<RemoteSong>, fromCache: boolean) => void): Unsubscribe {
        const base = `libraries/${libraryId}/songs`;
        return this.watch(() =>
            next(
                this.children(base).map(([id, d]) => this.toSong(`${base}/${id}`, d, true)),
                this.fromCache,
            ),
        );
    }

    public override watchPlaylists(libraryId: string, next: (list: Array<RemotePlaylist>) => void): Unsubscribe {
        const base = `libraries/${libraryId}/playlists`;
        return this.watch(() =>
            next(
                this.children(base).map(([id, d]) => ({
                    id,
                    name: d['name'] as string,
                    songIds: d['songIds'] as Array<string>,
                    version: d['version'] as number,
                    deleted: d['deleted'] === true,
                    pending: this.pendingPaths.has(`${base}/${id}`),
                })),
            ),
        );
    }

    public override watchSession(
        libraryId: string,
        sessionId: string,
        next: (session: import('./shared-store').RemoteSession | null) => void,
    ): Unsubscribe {
        const path = `libraries/${libraryId}/sessions/${sessionId}`;
        return this.watch(() => {
            const d = this.docs.get(path);
            if (!d) {
                return next(null);
            }
            next({
                leaderUid: (d['leaderUid'] as string) ?? '',
                leaderName: (d['leaderName'] as string) ?? '',
                songId: (d['songId'] as string | null) ?? null,
                playlistId: (d['playlistId'] as string | null) ?? null,
                transpose: Number(d['transpose'] ?? 0),
                updatedAtMs: (d['updatedAt'] as number) ?? null,
                active: d['active'] === true,
            });
        });
    }

    private watch(emit: () => void): Unsubscribe {
        this.listeners.add(emit);
        emit();
        return () => this.listeners.delete(emit);
    }

    private notify(): void {
        for (const emit of [...this.listeners]) {
            emit();
        }
    }

    /** Direct children documents of a collection path. */
    private children(collection: string): Array<[string, Doc]> {
        return [...this.docs]
            .filter(([path]) => path.startsWith(`${collection}/`) && !path.slice(collection.length + 1).includes('/'))
            .map(([path, d]) => [path.slice(collection.length + 1), d]);
    }

    private toSong(path: string, d: Doc, withPending: boolean): RemoteSong {
        return {
            id: path.split('/').pop() as string,
            source: d['source'] as string,
            title: d['title'] as string,
            subtitle: d['subtitle'] as string | undefined,
            version: d['version'] as number,
            updatedBy: d['updatedBy'] as string,
            updatedAtMs: (d['updatedAt'] as number) ?? null,
            deleted: d['deleted'] === true,
            pending: withPending && this.pendingPaths.has(path),
        };
    }

    private resolve(data: Record<string, WriteValue>): Doc {
        const out: Doc = {};
        for (const [key, value] of Object.entries(data)) {
            if (value === undefined) {
                continue;
            }
            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                out[key] = '$serverTimestamp' in value ? this.clock++ : value.$timestamp;
            } else {
                out[key] = value as unknown;
            }
        }
        return out;
    }
}
