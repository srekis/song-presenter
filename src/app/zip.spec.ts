import {buildZip} from './zip';

function u16(bytes: Uint8Array, offset: number): number {
    // biome-ignore lint/suspicious/noBitwiseOperators: binary decoding in test
    return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
    return (
        // biome-ignore lint/suspicious/noBitwiseOperators: binary decoding in test
        (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0
    );
}

describe('buildZip', () => {
    it('builds a readable stored zip with the given files', () => {
        const zip = buildZip([
            {name: 'a.spt', data: '{title: A}\n[C]hello\n'},
            {name: 'b.spt', data: '{title: B}\n[G]world\n'},
        ]);
        // local file header signature
        expect(zip[0]).toBe(0x50);
        expect(zip[1]).toBe(0x4b);
        expect(zip[2]).toBe(0x03);
        expect(zip[3]).toBe(0x04);
        // first file name
        expect(new TextDecoder().decode(zip.slice(30, 35))).toBe('a.spt');
        // central directory at end
        const text = Array.from(zip)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        expect(text).toContain('504b0102');
        expect(text).toContain('504b0506');
        // EOCD record count (2 files)
        const eocd = zip.length - 22;
        expect(u16(zip, eocd + 8)).toBe(2);
        expect(u16(zip, eocd + 10)).toBe(2);
        // first local header sizes
        expect(u32(zip, 18)).toBe(new TextEncoder().encode('{title: A}\n[C]hello\n').length);
    });
});
