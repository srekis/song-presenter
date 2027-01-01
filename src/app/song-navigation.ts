/** Id of the song next to `selectedId` in `visibleIds`; no wrapping. Without a selection the first one. */
export function neighbourId(visibleIds: ReadonlyArray<string>, selectedId: string | null, direction: -1 | 1): string | null {
    if (visibleIds.length === 0) {
        return null;
    }
    const index = selectedId === null ? -1 : visibleIds.indexOf(selectedId);
    if (index === -1) {
        return direction === 1 ? visibleIds[0] : null;
    }
    return visibleIds[index + direction] ?? null;
}

export interface KeyLike {
    key: string;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
}

/** Direction for a plain ArrowLeft/ArrowUp (-1) or ArrowRight/ArrowDown (1) press, otherwise null. */
export function keyDirection(event: KeyLike): -1 | 1 | null {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
        return null;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        return -1;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        return 1;
    }
    return null;
}

/** True for controls the user types into, where arrows must keep their own meaning. */
export function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
        return false;
    }
    return target.isContentEditable || !!target.closest('input, textarea, select, [contenteditable]');
}
