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
