/** Minimal ZIP (stored, no compression) for small text files. */

function crc32(data: Uint8Array): number {
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) {
        // biome-ignore lint/suspicious/noBitwiseOperators: ZIP CRC-32 requires bitwise math
        crc ^= data[i] as number;
        for (let b = 0; b < 8; b++) {
            // biome-ignore lint/suspicious/noBitwiseOperators: ZIP CRC-32 requires bitwise math
            crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
        }
    }
    // biome-ignore lint/suspicious/noBitwiseOperators: ZIP CRC-32 requires bitwise math
    return (crc ^ 0xffffffff) >>> 0;
}

function u16(n: number): Array<number> {
    // biome-ignore lint/suspicious/noBitwiseOperators: binary encoding
    return [n & 0xff, (n >>> 8) & 0xff];
}

function u32(n: number): Array<number> {
    // biome-ignore lint/suspicious/noBitwiseOperators: binary encoding
    return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

function concat(parts: Array<Uint8Array>): Uint8Array {
    const total = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
        out.set(p, offset);
        offset += p.length;
    }
    return out;
}

const encoder = new TextEncoder();

function bytes(value: string | Uint8Array): Uint8Array {
    return typeof value === 'string' ? encoder.encode(value) : value;
}

/** Creates a .zip archive containing the given files (stored, not compressed). */
export function buildZip(files: Array<{name: string; data: string | Uint8Array}>): Uint8Array {
    const local: Array<Uint8Array> = [];
    const central: Array<Uint8Array> = [];
    let offset = 0;
    const now = new Date();
    // biome-ignore lint/suspicious/noBitwiseOperators: DOS timestamp encoding
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
    // biome-ignore lint/suspicious/noBitwiseOperators: DOS date encoding
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

    for (const file of files) {
        const name = encoder.encode(file.name);
        const data = bytes(file.data);
        const crc = crc32(data);
        const header = new Uint8Array([
            0x50,
            0x4b,
            0x03,
            0x04,
            20,
            0,
            0,
            0,
            0,
            0,
            ...u16(dosTime),
            ...u16(dosDate),
            ...u32(crc),
            ...u32(data.length),
            ...u32(data.length),
            ...u16(name.length),
            0,
            0,
        ]);
        local.push(header, name, data);
        central.push(
            new Uint8Array([
                0x50,
                0x4b,
                0x01,
                0x02,
                20,
                0,
                20,
                0,
                0,
                0,
                0,
                0,
                ...u16(dosTime),
                ...u16(dosDate),
                ...u32(crc),
                ...u32(data.length),
                ...u32(data.length),
                ...u16(name.length),
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                ...u32(offset),
            ]),
            name,
        );
        offset += header.length + name.length + data.length;
    }
    const centralBytes = concat(central);
    const eocd = new Uint8Array([
        0x50,
        0x4b,
        0x05,
        0x06,
        0,
        0,
        0,
        0,
        ...u16(files.length),
        ...u16(files.length),
        ...u32(centralBytes.length),
        ...u32(offset),
        0,
        0,
    ]);
    return concat([...local, centralBytes, eocd]);
}
