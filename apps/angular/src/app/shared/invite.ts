/** Invite codes and links; framework independent. */

export const InviteCodeLength = 24;
export const InviteValidDays = 7;
const Alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const CodePattern = /^[A-Za-z0-9_-]{20,128}$/;

/** URL-safe random code; `random` fills the array with random bytes (defaults to crypto). */
export function generateInviteCode(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
    const limit = 256 - (256 % Alphabet.length); // rejection sampling avoids modulo bias
    let code = '';
    while (code.length < InviteCodeLength) {
        for (const byte of random(new Uint8Array(InviteCodeLength * 2))) {
            if (byte < limit && code.length < InviteCodeLength) {
                code += Alphabet[byte % Alphabet.length];
            }
        }
    }
    return code;
}

export function isValidInviteCode(code: string): boolean {
    return CodePattern.test(code);
}

/** `<origin><base>#/join/<code>`; `base` is the app's base path (e.g. `/song-presenter/`). */
export function inviteLink(origin: string, base: string, code: string): string {
    const path = base.startsWith('/') ? base : `/${base}`;
    return `${origin}${path.endsWith('/') ? path : `${path}/`}#/join/${code}`;
}

/** Extracts the code from a location hash (`#/join/CODE`) or a full invite link; null when invalid. */
export function parseInvite(input: string): string | null {
    const match = /#?\/?join\/([^/?#\s]+)\s*$/.exec(input.trim());
    try {
        const code = match?.[1] ? decodeURIComponent(match[1]) : null;
        return code && isValidInviteCode(code) ? code : null;
    } catch {
        return null;
    }
}

export function inviteExpiry(nowMs: number, days = InviteValidDays): number {
    return nowMs + days * 24 * 60 * 60 * 1000;
}
