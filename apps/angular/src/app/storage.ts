import { Injectable } from '@angular/core';

export type StoreName = 'songs' | 'playlists';

/** Minimal persistence contract; the app uses IndexedDB, tests use an in-memory implementation. */
@Injectable({ providedIn: 'root', useFactory: () => new IndexedDbStorage() })
export abstract class SongStorage {
  abstract getAll<T>(store: StoreName): Promise<T[]>;
  abstract put(store: StoreName, value: { id: string }): Promise<void>;
  abstract remove(store: StoreName, id: string): Promise<void>;
}

const DB_NAME = 'song-presenter';
const STORES: StoreName[] = ['songs', 'playlists'];

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class IndexedDbStorage extends SongStorage {
  private db?: Promise<IDBDatabase>;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        for (const name of STORES) request.result.createObjectStore(name, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  }

  private async store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
    const db = await this.open();
    return db.transaction(name, mode).objectStore(name);
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    return promisify((await this.store(store, 'readonly')).getAll() as IDBRequest<T[]>);
  }

  async put(store: StoreName, value: { id: string }): Promise<void> {
    await promisify((await this.store(store, 'readwrite')).put(value));
  }

  async remove(store: StoreName, id: string): Promise<void> {
    await promisify((await this.store(store, 'readwrite')).delete(id));
  }
}
