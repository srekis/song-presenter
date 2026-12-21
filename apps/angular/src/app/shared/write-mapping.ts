import type {WriteOp, WriteValue} from './write-plans';

/** The Firestore pieces a write plan needs; injected so this module stays SDK-agnostic. */
export interface WriteSdk<Ref, Ts, Batch extends BatchLike<Ref>> {
    serverTimestamp: () => Ts;
    timestampFromMillis: (ms: number) => Ts;
    docRef: (path: string) => Ref;
    newBatch: () => Batch;
}

export interface BatchLike<Ref> {
    set(ref: Ref, data: Record<string, unknown>): unknown;
    delete(ref: Ref): unknown;
}

export function toFirestoreValue<Ts>(
    value: WriteValue,
    sdk: Pick<WriteSdk<unknown, Ts, never>, 'serverTimestamp' | 'timestampFromMillis'>,
): unknown {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        return '$serverTimestamp' in value ? sdk.serverTimestamp() : sdk.timestampFromMillis(value.$timestamp);
    }
    return value;
}

export function toFirestoreData<Ts>(
    data: Record<string, WriteValue>,
    sdk: Pick<WriteSdk<unknown, Ts, never>, 'serverTimestamp' | 'timestampFromMillis'>,
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) {
            out[key] = toFirestoreValue(value, sdk);
        }
    }
    return out;
}

/** Builds one batch from a plan (not committed); the store and the rules integration test share this. */
export function buildBatch<Ref, Ts, Batch extends BatchLike<Ref>>(ops: Array<WriteOp>, sdk: WriteSdk<Ref, Ts, Batch>): Batch {
    const batch = sdk.newBatch();
    for (const op of ops) {
        const ref = sdk.docRef(op.path);
        if (op.type === 'set') {
            batch.set(ref, toFirestoreData(op.data, sdk));
        } else {
            batch.delete(ref);
        }
    }
    return batch;
}
