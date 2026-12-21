import { SongStorage, StoreName } from './storage';

/** In-memory SongStorage for tests. */
export class MemoryStorage extends SongStorage {
  readonly data: Record<StoreName, Map<string, { id: string }>> = {
    songs: new Map(),
    playlists: new Map(),
  };

  override getAll<T>(store: StoreName): Promise<T[]> {
    return Promise.resolve([...this.data[store].values()].map((v) => structuredClone(v) as T));
  }

  override put(store: StoreName, value: { id: string }): Promise<void> {
    this.data[store].set(value.id, structuredClone(value));
    return Promise.resolve();
  }

  override remove(store: StoreName, id: string): Promise<void> {
    this.data[store].delete(id);
    return Promise.resolve();
  }
}
