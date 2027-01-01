import {generateInviteCode, inviteExpiry, inviteLink, isValidInviteCode, parseInvite} from './invite';

describe('invite codes', () => {
    it('generates URL-safe codes of at least 20 characters that differ between calls', () => {
        const a = generateInviteCode();
        const b = generateInviteCode();
        expect(a).toMatch(/^[A-Za-z0-9]{24}$/);
        expect(isValidInviteCode(a)).toBe(true);
        expect(a).not.toBe(b);
    });

    it('maps random bytes onto the alphabet and skips biased bytes', () => {
        let calls = 0;
        const code = generateInviteCode((bytes) => {
            calls++;
            // first call: all bytes above the rejection limit (224 of 256 are usable for 56 characters) are skipped
            bytes.fill(calls === 1 ? 250 : 7);
            return bytes;
        });
        expect(calls).toBe(2);
        expect(code).toBe('H'.repeat(24));
    });

    it('builds the link from origin and base path', () => {
        expect(inviteLink('https://srekis.github.io', '/song-presenter/', 'abc')).toBe(
            'https://srekis.github.io/song-presenter/#/join/abc',
        );
        expect(inviteLink('http://localhost:4200', '/', 'x')).toBe('http://localhost:4200/#/join/x');
        expect(inviteLink('https://h.test', 'app', 'x')).toBe('https://h.test/app/#/join/x');
    });

    it('parses the code back from a hash or a full link', () => {
        const code = 'Q7mZk2LpXe9RtVb4NcHs8WaD';
        expect(parseInvite(`#/join/${code}`)).toBe(code);
        expect(parseInvite(inviteLink('https://srekis.github.io', '/song-presenter/', code))).toBe(code);
        expect(parseInvite(`  ${code}`.replace(code, `#/join/${code}  `))).toBe(code);
    });

    it('rejects short, foreign or malformed input', () => {
        expect(parseInvite('#/join/short')).toBeNull();
        expect(parseInvite('#/songs/Q7mZk2LpXe9RtVb4NcHs8WaD')).toBeNull();
        expect(parseInvite('')).toBeNull();
        expect(parseInvite('#/join/Q7mZk2LpXe9RtVb4NcHs8WaD/extra')).toBeNull();
        expect(parseInvite('#/join/%E0%A4%A')).toBeNull();
    });

    it('expires after 7 days by default', () => {
        expect(inviteExpiry(1_000)).toBe(1_000 + 7 * 86_400_000);
        expect(inviteExpiry(0, 1)).toBe(86_400_000);
    });
});
