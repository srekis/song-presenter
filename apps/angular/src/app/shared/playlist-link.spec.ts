import {isValidLinkId, parsePlaylistLink, playlistLink} from './playlist-link';

const Ref = {libraryId: 'b3f9c2d4-71aa-4e0b-9c15-2d8e6f40a7c1', playlistId: '0e51d7a8-3b6c-4f92-8a1d-c4e7b95f2036'};

describe('playlist links', () => {
    it('builds the link from origin, base path and both ids', () => {
        expect(playlistLink('https://song-presenter.web.app', '/', Ref)).toBe(
            `https://song-presenter.web.app/#/playlist/${Ref.libraryId}/${Ref.playlistId}`,
        );
        expect(playlistLink('https://h.test', 'app', {libraryId: 'L7', playlistId: 'p9'})).toBe('https://h.test/app/#/playlist/L7/p9');
    });

    it('parses the ids back from a hash or a full link', () => {
        expect(parsePlaylistLink(`#/playlist/${Ref.libraryId}/${Ref.playlistId}`)).toEqual(Ref);
        expect(parsePlaylistLink(playlistLink('https://song-presenter.web.app', '/', Ref))).toEqual(Ref);
    });

    it('tolerates surrounding whitespace', () => {
        expect(parsePlaylistLink('  #/playlist/L7/p9 \n')).toEqual({libraryId: 'L7', playlistId: 'p9'});
    });

    it('decodes percent-encoded ids', () => {
        expect(parsePlaylistLink('#/playlist/L%2D7/p%5F9')).toEqual({libraryId: 'L-7', playlistId: 'p_9'});
    });

    it('rejects missing, extra or foreign parts', () => {
        expect(parsePlaylistLink('')).toBeNull();
        expect(parsePlaylistLink('#/playlist/L7')).toBeNull();
        expect(parsePlaylistLink('#/playlist/L7/')).toBeNull();
        expect(parsePlaylistLink('#/playlist/L7/p9/extra')).toBeNull();
        expect(parsePlaylistLink('#/playlist/L7/p9?x=1')).toBeNull();
        expect(parsePlaylistLink('#/songs/L7/p9')).toBeNull();
        expect(parsePlaylistLink('junk #/playlist/L7/p9 junk')).toBeNull();
    });

    it('rejects ids with unsafe characters or bad encoding', () => {
        expect(parsePlaylistLink('#/playlist/L%2F7/p9')).toBeNull();
        expect(parsePlaylistLink('#/playlist/L7/p%20x')).toBeNull();
        expect(parsePlaylistLink('#/playlist/%E0%A4%A/p9')).toBeNull();
        expect(parsePlaylistLink(`#/playlist/${'a'.repeat(129)}/p9`)).toBeNull();
    });

    it('validates ids', () => {
        expect(isValidLinkId('abc-DEF_123')).toBe(true);
        expect(isValidLinkId('')).toBe(false);
        expect(isValidLinkId('a b')).toBe(false);
    });
});
