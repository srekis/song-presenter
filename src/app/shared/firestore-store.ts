import {
    collection,
    doc,
    documentId,
    type Firestore,
    getDoc,
    getDocFromServer,
    getDocs,
    initializeFirestore,
    onSnapshot,
    orderBy,
    persistentLocalCache,
    persistentMultipleTabManager,
    type QueryDocumentSnapshot,
    query,
    serverTimestamp,
    Timestamp,
    waitForPendingWrites,
    writeBatch,
} from 'firebase/firestore';
import {firebaseApp} from './firebase-app';
import {
    type RemoteInvite,
    type RemoteMember,
    type RemoteMembership,
    type RemotePlaylist,
    type RemoteRevision,
    type RemoteSession,
    type RemoteSong,
    SharedStore,
    type Unsubscribe,
} from './shared-store';
import {buildBatch} from './write-mapping';
import type {Role, WriteOp} from './write-plans';

function millis(value: unknown): number | null {
    return value instanceof Timestamp ? value.toMillis() : null;
}

function toSong(d: QueryDocumentSnapshot): RemoteSong {
    const data = d.data({serverTimestamps: 'estimate'});
    return {
        id: d.id,
        source: String(data['source'] ?? ''),
        title: String(data['title'] ?? ''),
        subtitle: typeof data['subtitle'] === 'string' ? data['subtitle'] : undefined,
        version: Number(data['version'] ?? 0),
        updatedBy: String(data['updatedBy'] ?? ''),
        updatedAtMs: millis(data['updatedAt']),
        deleted: data['deleted'] === true,
        pending: d.metadata.hasPendingWrites,
    };
}

/** Real Firestore-backed store. Compiled and linted but not unit tested (no emulator). */
class FirestoreSharedStore extends SharedStore {
    private readonly db: Firestore = initializeFirestore(firebaseApp(), {
        localCache: persistentLocalCache({tabManager: persistentMultipleTabManager()}),
    });

    public override async commit(ops: Array<WriteOp>): Promise<void> {
        const batch = buildBatch(ops, {
            serverTimestamp,
            timestampFromMillis: (ms) => Timestamp.fromMillis(ms),
            docRef: (path) => doc(this.db, path),
            newBatch: () => writeBatch(this.db),
        });
        await batch.commit();
    }

    public override async getInvite(code: string): Promise<RemoteInvite | null> {
        const snap = await getDoc(doc(this.db, 'invites', code));
        if (!snap.exists()) {
            return null;
        }
        const data = snap.data();
        return {libraryId: String(data['libraryId']), expiresAtMs: millis(data['expiresAt'])};
    }

    public override async getSongFromServer(libraryId: string, songId: string): Promise<RemoteSong | null> {
        const snap = await getDocFromServer(doc(this.db, 'libraries', libraryId, 'songs', songId));
        return snap.exists() ? toSong(snap as QueryDocumentSnapshot) : null;
    }

    public override async getRevisions(libraryId: string, songId: string): Promise<Array<RemoteRevision>> {
        const snap = await getDocs(
            query(collection(this.db, 'libraries', libraryId, 'songs', songId, 'revisions'), orderBy('version', 'desc')),
        );
        return snap.docs.map((d) => ({
            version: Number(d.data()['version']),
            source: String(d.data()['source'] ?? ''),
            updatedBy: String(d.data()['updatedBy'] ?? ''),
            updatedAtMs: millis(d.data({serverTimestamps: 'estimate'})['updatedAt']),
        }));
    }

    public override waitForPendingWrites(): Promise<void> {
        return waitForPendingWrites(this.db);
    }

    public override watchMemberships(uid: string, next: (list: Array<RemoteMembership>) => void, error: (e: unknown) => void): Unsubscribe {
        return onSnapshot(
            collection(this.db, 'users', uid, 'memberships'),
            (snap) =>
                next(
                    snap.docs.map((d) => ({
                        libraryId: d.id,
                        name: String(d.data()['name'] ?? ''),
                        role: (d.data()['role'] === 'owner' ? 'owner' : 'editor') as Role,
                    })),
                ),
            error,
        );
    }

    public override watchLibrary(libraryId: string, next: (name: string | null) => void, error: (e: unknown) => void): Unsubscribe {
        return onSnapshot(
            doc(this.db, 'libraries', libraryId),
            (snap) => next(snap.exists() ? String(snap.data()['name'] ?? '') : null),
            error,
        );
    }

    public override watchMembers(libraryId: string, next: (list: Array<RemoteMember>) => void, error: (e: unknown) => void): Unsubscribe {
        return onSnapshot(
            query(collection(this.db, 'libraries', libraryId, 'members'), orderBy(documentId())),
            (snap) =>
                next(
                    snap.docs.map((d) => ({
                        uid: d.id,
                        role: (d.data()['role'] === 'owner' ? 'owner' : 'editor') as Role,
                        displayName: String(d.data()['displayName'] ?? ''),
                    })),
                ),
            error,
        );
    }

    public override watchSongs(
        libraryId: string,
        next: (songs: Array<RemoteSong>, fromCache: boolean) => void,
        error: (e: unknown) => void,
    ): Unsubscribe {
        return onSnapshot(
            collection(this.db, 'libraries', libraryId, 'songs'),
            {includeMetadataChanges: true},
            (snap) => next(snap.docs.map(toSong), snap.metadata.fromCache),
            error,
        );
    }

    public override watchPlaylists(
        libraryId: string,
        next: (playlists: Array<RemotePlaylist>) => void,
        error: (e: unknown) => void,
    ): Unsubscribe {
        return onSnapshot(
            collection(this.db, 'libraries', libraryId, 'playlists'),
            {includeMetadataChanges: true},
            (snap) =>
                next(
                    snap.docs.map((d) => ({
                        id: d.id,
                        name: String(d.data()['name'] ?? ''),
                        songIds: Array.isArray(d.data()['songIds']) ? (d.data()['songIds'] as Array<string>) : [],
                        version: Number(d.data()['version'] ?? 0),
                        deleted: d.data()['deleted'] === true,
                        pending: d.metadata.hasPendingWrites,
                    })),
                ),
            error,
        );
    }

    public override watchSessions(
        libraryId: string,
        next: (sessions: Array<RemoteSession>) => void,
        error: (e: unknown) => void,
    ): Unsubscribe {
        return onSnapshot(
            collection(this.db, 'libraries', libraryId, 'sessions'),
            {includeMetadataChanges: true},
            (snap) =>
                next(
                    snap.docs.map((d) => {
                        const data = d.data({serverTimestamps: 'estimate'});
                        return {
                            id: d.id,
                            leaderUid: String(data['leaderUid'] ?? d.id),
                            leaderName: String(data['leaderName'] ?? ''),
                            songId: typeof data['songId'] === 'string' ? data['songId'] : null,
                            playlistId: typeof data['playlistId'] === 'string' ? data['playlistId'] : null,
                            transpose: Number(data['transpose'] ?? 0),
                            updatedAtMs: millis(data['updatedAt']),
                            active: data['active'] === true,
                        };
                    }),
                ),
            error,
        );
    }
}

let store: SharedStore | undefined;

/** One store per page: initializeFirestore may only be called once. */
export function createFirestoreStore(): SharedStore {
    store ??= new FirestoreSharedStore();
    return store;
}
