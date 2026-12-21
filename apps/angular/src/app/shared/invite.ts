/** Invite codes and links; framework independent. */

export const INVITE_CODE_LENGTH = 24;
export const INVITE_VALID_DAYS = 7;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const CODE_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;

/** URL-safe random code; `random` fills the array with random bytes (defaults to crypto). */
export function generateInviteCode(
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (b) => crypto.getRandomValues(b),
): string {
  const limit = 256 - (256 % ALPHABET.length); // rejection sampling avoids modulo bias
  let code = '';
  while (code.length < INVITE_CODE_LENGTH) {
    for (const byte of random(new Uint8Array(INVITE_CODE_LENGTH * 2))) {
      if (byte < limit && code.length < INVITE_CODE_LENGTH)
        code += ALPHABET[byte % ALPHABET.length];
    }
  }
  return code;
}

export function isValidInviteCode(code: string): boolean {
  return CODE_PATTERN.test(code);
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

export function inviteExpiry(nowMs: number, days = INVITE_VALID_DAYS): number {
  return nowMs + days * 24 * 60 * 60 * 1000;
}
