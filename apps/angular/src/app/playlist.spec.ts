import type {Playlist} from './models';
import {addSong, addSongs, editPlaylist, moveSong, removeSong, renamePlaylist} from './playlist';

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

    it('appends several songs in the given order, skipping known and repeated ones', () => {
        expect(addSongs(base, ['z', 'b', 'y', 'z', 'x']).songIds).toEqual(['a', 'b', 'c', 'd', 'z', 'y', 'x']);
    });

    it('edits a playlist: renames, drops unticked songs, keeps manual order and appends new ones', () => {
        const manual: Playlist = {id: 'p2', name: 'Old', songIds: ['d', 'a', 'c', 'b']};
        const edited = editPlaylist(manual, ' Fresh ', ['a', 'b', 'c', 'e', 'f']);
        expect(edited).toEqual({id: 'p2', name: 'Fresh', songIds: ['a', 'c', 'b', 'e', 'f']});
    });

    it('returns the same playlist when an edit changes nothing', () => {
        expect(editPlaylist(base, 'Sunday', ['d', 'c', 'b', 'a'])).toBe(base);
    });

    it('ignores a blank name in an edit but still applies the songs', () => {
        expect(editPlaylist(base, '  ', ['b']).name).toBe('Sunday');
        expect(editPlaylist(base, '  ', ['b']).songIds).toEqual(['b']);
    });

    it('does not change the playlist when addSongs has nothing new', () => {
        expect(addSongs(base, ['c', 'a'])).toBe(base);
        expect(addSongs(base, [])).toBe(base);
    });
});
