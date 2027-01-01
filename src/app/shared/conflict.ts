/** Optimistic-concurrency helpers for shared songs. */
import {t} from '../i18n/i18n';

/** The remote version moved past the one the edit started from. */
export function isConflict(baseVersion: number, remoteVersion: number): boolean {
    return remoteVersion > baseVersion;
}

const RejectionCodes = new Set(['permission-denied', 'failed-precondition', 'aborted']);

/** Whether a failed write may have been rejected because the remote version moved. */
export function isWriteRejection(error: unknown): boolean {
    const code = (error as {code?: unknown} | null)?.code;
    return typeof code === 'string' && RejectionCodes.has(code.replace(/^firestore\//, ''));
}

export type SyncState = 'saved' | 'saving' | 'offline';

/** Indicator for a shared song from Firestore snapshot metadata. */
export function syncState(meta: {pending: boolean; fromCache: boolean}): SyncState {
    if (!meta.pending) {
        return 'saved';
    }
    return meta.fromCache ? 'offline' : 'saving';
}

/** Text of the indicator in the active language. */
export function syncLabelOf(state: SyncState): string {
    switch (state) {
        case 'saved':
            return t('syncSaved');
        case 'saving':
            return t('syncSaving');
        case 'offline':
            return t('syncOffline');
    }
}
