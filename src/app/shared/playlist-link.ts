/** Links to a playlist of a shared library; framework independent. Carry identifiers only, never content. */

export interface PlaylistRef {
    libraryId: string;
    playlistId: string;
}

const IdPattern = /^[A-Za-z0-9_-]{1,128}$/;

export function isValidLinkId(id: string): boolean {
    return IdPattern.test(id);
}

/** `<origin><base>#/playlist/<libraryId>/<playlistId>`; `base` is the app's base path (e.g. `/`). */
export function playlistLink(origin: string, base: string, ref: PlaylistRef): string {
    const path = base.startsWith('/') ? base : `/${base}`;
    const root = `${origin}${path.endsWith('/') ? path : `${path}/`}`;
    return `${root}#/playlist/${encodeURIComponent(ref.libraryId)}/${encodeURIComponent(ref.playlistId)}`;
}

/** Extracts the ids from a location hash (`#/playlist/LIB/PL`) or a full link; null when invalid. */
export function parsePlaylistLink(input: string): PlaylistRef | null {
    const match = /#?\/?playlist\/([^/?#\s]+)\/([^/?#\s]+)\s*$/.exec(input.trim());
    if (!match) {
        return null;
    }
    try {
        const libraryId = decodeURIComponent(match[1] ?? '');
        const playlistId = decodeURIComponent(match[2] ?? '');
        return isValidLinkId(libraryId) && isValidLinkId(playlistId) ? {libraryId, playlistId} : null;
    } catch {
        return null;
    }
}
