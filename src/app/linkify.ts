export interface TextPart {
    text: string;
    /** Set for web addresses; those are rendered as links. */
    href?: string;
}

const UrlPattern = /https?:\/\/[^\s<>"']+/gi;
/** Punctuation that normally ends a sentence rather than the address. */
const Trailing = /[.,;:!?)\]}]+$/;

/** Splits text into plain parts and http(s) addresses (only those schemes, so no `javascript:` links). */
export function linkify(text: string): Array<TextPart> {
    const parts: Array<TextPart> = [];
    let last = 0;
    for (const match of text.matchAll(UrlPattern)) {
        const url = match[0].replace(Trailing, '');
        const start = match.index;
        if (start > last) {
            parts.push({text: text.slice(last, start)});
        }
        parts.push({text: url, href: url});
        last = start + url.length;
    }
    if (last < text.length) {
        parts.push({text: text.slice(last)});
    }
    return parts.length ? parts : [{text}];
}
