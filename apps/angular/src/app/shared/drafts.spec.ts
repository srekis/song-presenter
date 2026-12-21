import {classifyDraft, type Draft, DraftStore, type KeyValueStorage} from './drafts';

class MapStorage implements KeyValueStorage {
    public readonly map = new Map<string, string>();
    public get length(): number {
        return this.map.size;
    }
    public getItem(key: string): string | null {
        return this.map.get(key) ?? null;
    }
    public setItem(key: string, value: string): void {
        this.map.set(key, value);
    }
    public removeItem(key: string): void {
        this.map.delete(key);
    }
    public key(index: number): string | null {
        return [...this.map.keys()][index] ?? null;
    }
}

const draft = (songId: string, source: string, baseVersion = 4): Draft => ({
    libraryId: 'lib1',
    songId,
    source,
    baseVersion,
    submitted: true,
});

describe('DraftStore', () => {
    it('saves, loads and clears a draft per library and song', () => {
        const store = new DraftStore(new MapStorage());
        store.save(draft('s1', '[C]moje', 7));
        expect(store.load('lib1', 's1')).toEqual(draft('s1', '[C]moje', 7));
        store.clear('lib1', 's1');
        expect(store.load('lib1', 's1')).toBeNull();
    });

    it('lists only drafts of the given library', () => {
        const storage = new MapStorage();
        const store = new DraftStore(storage);
        store.save(draft('s1', 'a'));
        store.save(draft('s2', 'b'));
        store.save({...draft('s3', 'c'), libraryId: 'lib2'});
        storage.setItem('unrelated', 'x');
        expect(
            store
                .list('lib1')
                .map((d) => d.songId)
                .sort(),
        ).toEqual(['s1', 's2']);
    });

    it('ignores corrupt entries', () => {
        const storage = new MapStorage();
        storage.setItem('sp.draft.lib1.s1', '{not json');
        storage.setItem('sp.draft.lib1.s2', '{"songId":1}');
        const store = new DraftStore(storage);
        expect(store.load('lib1', 's1')).toBeNull();
        expect(store.list('lib1')).toEqual([]);
    });
});

describe('classifyDraft', () => {
    it('is obsolete when the server already has the same text', () => {
        expect(classifyDraft(draft('s1', 'same'), {source: 'same'})).toBe('obsolete');
    });

    it('asks for recovery when the server text differs', () => {
        expect(classifyDraft(draft('s1', 'mine'), {source: 'theirs'})).toBe('recover');
    });

    it('is an orphan when the song no longer exists', () => {
        expect(classifyDraft(draft('s1', 'mine'), undefined)).toBe('orphan');
    });
});
