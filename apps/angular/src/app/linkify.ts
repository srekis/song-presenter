export interface TextPart {
  text: string;
  /** Set for web addresses; those are rendered as links. */
  href?: string;
}

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
/** Punctuation that normally ends a sentence rather than the address. */
const TRAILING = /[.,;:!?)\]}]+$/;

/** Splits text into plain parts and http(s) addresses (only those schemes, so no `javascript:` links). */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0].replace(TRAILING, '');
    const start = match.index;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts.length ? parts : [{ text }];
}
