/** Splits a list into chunks of at most `size` items. */
export function chunk<T>(items: ReadonlyArray<T>, size: number): Array<Array<T>> {
    if (size < 1) {
        throw new Error('chunk size must be positive');
    }
    const out: Array<Array<T>> = [];
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }
    return out;
}

/** Each uploaded song is 2 writes (song + revision), a batch holds at most 500. */
export const UploadChunk = 200;

export interface UploadCandidate {
    title: string;
    source: string;
}

const key = (s: UploadCandidate) => `${s.title}\u0000${s.source}`;

/** Drops songs that already exist remotely (same title and source) and duplicates within the input. */
export function dedupeForUpload<T extends UploadCandidate>(
    candidates: ReadonlyArray<T>,
    existing: ReadonlyArray<UploadCandidate>,
): Array<T> {
    const seen = new Set(existing.map(key));
    const out: Array<T> = [];
    for (const c of candidates) {
        if (seen.has(key(c))) {
            continue;
        }
        seen.add(key(c));
        out.push(c);
    }
    return out;
}
