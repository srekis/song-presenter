import {SongStorage, type StoreName} from './storage';

/** In-memory SongStorage for tests. */
export class MemoryStorage extends SongStorage {
    public readonly data: Record<StoreName, Map<string, {id: string}>> = {
        songs: new Map(),
        playlists: new Map(),
    };

    public override getAll<T>(store: StoreName): Promise<Array<T>> {
        return Promise.resolve([...this.data[store].values()].map((v) => structuredClone(v) as T));
    }

    public override put(store: StoreName, value: {id: string}): Promise<void> {
        this.data[store].set(value.id, structuredClone(value));
        return Promise.resolve();
    }

    public override remove(store: StoreName, id: string): Promise<void> {
        this.data[store].delete(id);
        return Promise.resolve();
    }
}
