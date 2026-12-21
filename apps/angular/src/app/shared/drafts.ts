/** Locally kept drafts of shared songs, so text survives a rejected or never acknowledged write. */

export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
    readonly length: number;
    key(index: number): string | null;
}

export interface Draft {
    libraryId: string;
    songId: string;
    source: string;
    /** Remote version the draft was based on. */
    baseVersion: number;
    /** True once Save was pressed (a write was issued), false for text merely typed. */
    submitted: boolean;
}

const Prefix = 'sp.draft.';

export class DraftStore {
    public constructor(private readonly storage: KeyValueStorage) {}

    public save(draft: Draft): void {
        try {
            this.storage.setItem(this.key(draft.libraryId, draft.songId), JSON.stringify(draft));
        } catch {
            // storage full or unavailable: the draft is a best-effort safety net
        }
    }

    public load(libraryId: string, songId: string): Draft | null {
        return parseDraft(this.storage.getItem(this.key(libraryId, songId)));
    }

    public clear(libraryId: string, songId: string): void {
        this.storage.removeItem(this.key(libraryId, songId));
    }

    public list(libraryId: string): Array<Draft> {
        const prefix = `${Prefix}${libraryId}.`;
        const out: Array<Draft> = [];
        for (let i = 0; i < this.storage.length; i++) {
            const k = this.storage.key(i);
            const draft = k?.startsWith(prefix) ? parseDraft(this.storage.getItem(k)) : null;
            if (draft) {
                out.push(draft);
            }
        }
        return out;
    }

    private key(libraryId: string, songId: string): string {
        return `${Prefix}${libraryId}.${songId}`;
    }
}

function parseDraft(raw: string | null): Draft | null {
    if (!raw) {
        return null;
    }
    try {
        const d = JSON.parse(raw) as Partial<Draft>;
        return typeof d.libraryId === 'string' &&
            typeof d.songId === 'string' &&
            typeof d.source === 'string' &&
            typeof d.baseVersion === 'number'
            ? {...(d as Draft), submitted: !!d.submitted}
            : null;
    } catch {
        return null;
    }
}

export type DraftOutcome = 'obsolete' | 'orphan' | 'recover';

/** What to do with a stored draft once pending writes were flushed and the remote song is known. */
export function classifyDraft(draft: Draft, remote: {source: string; deleted?: boolean} | undefined): DraftOutcome {
    if (!remote) {
        return 'orphan';
    }
    return remote.source === draft.source ? 'obsolete' : 'recover';
}
