import {Injectable} from '@angular/core';

export type StoreName = 'songs' | 'playlists';

/** Minimal persistence contract; the app uses IndexedDB, tests use an in-memory implementation. */
@Injectable({providedIn: 'root', useFactory: () => new IndexedDbStorage()})
export abstract class SongStorage {
    public abstract getAll<T>(store: StoreName): Promise<Array<T>>;
    public abstract put(store: StoreName, value: {id: string}): Promise<void>;
    public abstract remove(store: StoreName, id: string): Promise<void>;
}

const DbName = 'song-presenter';
const Stores: Array<StoreName> = ['songs', 'playlists'];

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
            const request = indexedDB.open(DbName, 1);
            request.onupgradeneeded = () => {
                for (const name of Stores) {
                    request.result.createObjectStore(name, {keyPath: 'id'});
                }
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

    public async getAll<T>(store: StoreName): Promise<Array<T>> {
        return promisify((await this.store(store, 'readonly')).getAll() as IDBRequest<Array<T>>);
    }

    public async put(store: StoreName, value: {id: string}): Promise<void> {
        await promisify((await this.store(store, 'readwrite')).put(value));
    }

    public async remove(store: StoreName, id: string): Promise<void> {
        await promisify((await this.store(store, 'readwrite')).delete(id));
    }
}
