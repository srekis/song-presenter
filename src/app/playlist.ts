import type {Playlist} from './models';

/** Pure playlist operations; each returns a new playlist (or the same one when nothing changes). */

export function addSong(playlist: Playlist, songId: string): Playlist {
    if (playlist.songIds.includes(songId)) {
        return playlist;
    }
    return {...playlist, songIds: [...playlist.songIds, songId]};
}

export function removeSong(playlist: Playlist, songId: string): Playlist {
    return {...playlist, songIds: playlist.songIds.filter((id) => id !== songId)};
}

/** Moves a song one position up (-1) or down (+1); no-op at the edges or for unknown songs. */
export function moveSong(playlist: Playlist, songId: string, direction: -1 | 1): Playlist {
    const from = playlist.songIds.indexOf(songId);
    const to = from + direction;
    if (from === -1 || to < 0 || to >= playlist.songIds.length) {
        return playlist;
    }
    const songIds = [...playlist.songIds];
    [songIds[from], songIds[to]] = [songIds[to] as string, songIds[from] as string];
    return {...playlist, songIds};
}

export function renamePlaylist(playlist: Playlist, name: string): Playlist {
    const trimmed = name.trim();
    return trimmed ? {...playlist, name: trimmed} : playlist;
}

/** Appends the songs missing from the playlist, in the given order; duplicates are skipped. */
export function addSongs(playlist: Playlist, songIds: ReadonlyArray<string>): Playlist {
    const known = new Set(playlist.songIds);
    const fresh = songIds.filter((id) => !known.has(id) && known.add(id));
    return fresh.length ? {...playlist, songIds: [...playlist.songIds, ...fresh]} : playlist;
}

/**
 * Applies an edit: renames (blank keeps the old name), drops songs not in `songIds`, keeps the manual order
 * of the remaining ones and appends the newly added ones at the end in the order given.
 */
export function editPlaylist(playlist: Playlist, name: string, songIds: ReadonlyArray<string>): Playlist {
    const wanted = new Set(songIds);
    const renamed = renamePlaylist(playlist, name);
    const kept = {...renamed, songIds: renamed.songIds.filter((id) => wanted.has(id))};
    const next = addSongs(kept, songIds);
    const same =
        next.name === playlist.name &&
        next.songIds.length === playlist.songIds.length &&
        next.songIds.every((id, i) => id === playlist.songIds[i]);
    return same ? playlist : next;
}
