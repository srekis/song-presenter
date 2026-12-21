import type {Playlist} from './models';
import {addSong, moveSong, removeSong, renamePlaylist} from './playlist';

const base: Playlist = {id: 'p1', name: 'Sunday', songIds: ['a', 'b', 'c', 'd']};

describe('playlist operations', () => {
    it('appends a song at the end', () => {
        expect(addSong(base, 'e').songIds).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('removes a song and keeps the order of the rest', () => {
        expect(removeSong(base, 'b').songIds).toEqual(['a', 'c', 'd']);
    });

    it('moves a song up and down by one position', () => {
        expect(moveSong(base, 'c', -1).songIds).toEqual(['a', 'c', 'b', 'd']);
        expect(moveSong(base, 'b', 1).songIds).toEqual(['a', 'c', 'b', 'd']);
    });

    it('renames a playlist with a trimmed name', () => {
        expect(renamePlaylist(base, '  Evening  ').name).toBe('Evening');
    });

    it('does not add a duplicate song', () => {
        expect(addSong(base, 'c')).toBe(base);
    });

    it('does not move past the edges or an unknown song', () => {
        expect(moveSong(base, 'a', -1)).toBe(base);
        expect(moveSong(base, 'd', 1)).toBe(base);
        expect(moveSong(base, 'zzz', 1)).toBe(base);
    });

    it('ignores a blank rename', () => {
        expect(renamePlaylist(base, '   ')).toBe(base);
    });
});
