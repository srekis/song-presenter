import {isConflict, isWriteRejection, syncState} from './conflict';

describe('conflict detection', () => {
    it('is a conflict only when the remote version is newer than the base', () => {
        expect(isConflict(3, 4)).toBe(true);
        expect(isConflict(3, 3)).toBe(false);
        expect(isConflict(5, 2)).toBe(false);
    });

    it('recognizes rejection errors, with or without the firestore/ prefix', () => {
        expect(isWriteRejection({code: 'permission-denied'})).toBe(true);
        expect(isWriteRejection({code: 'firestore/failed-precondition'})).toBe(true);
        expect(isWriteRejection({code: 'aborted'})).toBe(true);
        expect(isWriteRejection({code: 'unavailable'})).toBe(false);
        expect(isWriteRejection(new Error('x'))).toBe(false);
        expect(isWriteRejection(null)).toBe(false);
    });

    it('derives the sync indicator from snapshot metadata', () => {
        expect(syncState({pending: false, fromCache: false})).toBe('saved');
        expect(syncState({pending: false, fromCache: true})).toBe('saved');
        expect(syncState({pending: true, fromCache: false})).toBe('saving');
        expect(syncState({pending: true, fromCache: true})).toBe('offline');
    });
});
