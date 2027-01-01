/** A song a playlist entry can be resolved to. */
export interface MatchCandidate {
    /** Opaque unique key of the song (existing library song or song about to be imported). */
    key: string;
    title: string;
    /** Original file name without extension; only known for songs imported in this session. */
    fileBase?: string;
}

export type MatchStatus = 'exact' | 'approx' | 'suggested' | 'ambiguous' | 'missing';

export interface EntryMatch {
    entry: string;
    status: MatchStatus;
    /** Resolved song (`exact`, `approx`). */
    key?: string;
    /** Proposed song (`suggested`), used only when the user accepts it. */
    suggestion?: string;
    /** Songs tied at the same tier (`ambiguous`). */
    tied?: Array<string>;
}

export const FuzzyThreshold = 0.85;

/** Lowercase, no diacritics, punctuation (including `/`, `_`, `-`) as single spaces. */
export function normalizeName(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

/** The entry followed by shorter forms with trailing ` - <text>` segments / a parenthetical removed. */
export function strippedVariants(entry: string): Array<string> {
    const out: Array<string> = [];
    let current = entry.trim();
    const push = (value: string) => {
        const v = value.trim();
        if (v && v !== out[out.length - 1]) {
            out.push(v);
        }
        return v;
    };
    push(current);
    for (;;) {
        const noParen = current.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '');
        const dash = Math.max(noParen.lastIndexOf(' - '), noParen.lastIndexOf(' – '), noParen.lastIndexOf(' — '));
        let next = current;
        if (noParen !== current) {
            next = noParen;
        } else if (dash > 0) {
            next = noParen.slice(0, dash);
        }
        if (next === current || !next.trim()) {
            return out;
        }
        current = push(next);
    }
}

function levenshtein(a: string, b: string): number {
    if (a === b) {
        return 0;
    }
    let prev = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(
                (prev[j] as number) + 1,
                (row[j - 1] as number) + 1,
                (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
            );
        }
        prev = row;
    }
    return prev[b.length] as number;
}

function ratio(a: string, b: string): number {
    const longest = Math.max(a.length, b.length);
    if (longest === 0) {
        return 1;
    }
    if (Math.abs(a.length - b.length) / longest > 1 - FuzzyThreshold) {
        return 0;
    }
    return 1 - levenshtein(a, b) / longest;
}

const sortedTokens = (s: string) => s.split(' ').sort().join(' ');

/** 0..1; word order does not matter. */
export function similarity(a: string, b: string): number {
    return Math.max(ratio(a, b), ratio(sortedTokens(a), sortedTokens(b)));
}

function add(index: Map<string, Array<string>>, name: string, key: string): void {
    if (!name) {
        return;
    }
    const keys = index.get(name);
    if (!keys) {
        index.set(name, [key]);
    } else if (!keys.includes(key)) {
        keys.push(key);
    }
}

/**
 * Resolves playlist entries to songs, deterministically:
 * 1 exact file name, 2 exact title (both after normalisation) -> `exact`;
 * 3 the same after stripping trailing ` - …` segments -> `approx`;
 * 4 unique fuzzy best (>= 0.85) -> `suggested`; several songs tied at a tier -> `ambiguous`.
 */
export function matchEntries(entries: ReadonlyArray<string>, pool: ReadonlyArray<MatchCandidate>): Array<EntryMatch> {
    const byFile = new Map<string, Array<string>>();
    const byTitle = new Map<string, Array<string>>();
    const titles: Array<{name: string; key: string}> = [];
    for (const c of pool) {
        if (c.fileBase !== undefined) {
            add(byFile, normalizeName(c.fileBase), c.key);
        }
        const name = normalizeName(c.title);
        add(byTitle, name, c.key);
        titles.push({name, key: c.key});
        if (c.fileBase !== undefined) {
            titles.push({name: normalizeName(c.fileBase), key: c.key});
        }
    }

    /** Tier 1 then 2 for one normalised name: a key, several tied keys or nothing. */
    const lookup = (name: string): Array<string> | undefined => byFile.get(name) ?? byTitle.get(name);

    return entries.map((entry): EntryMatch => {
        const variants = strippedVariants(entry);
        for (const [i, variant] of variants.entries()) {
            const found = lookup(normalizeName(variant));
            if (!found) {
                continue;
            }
            const status = i === 0 ? 'exact' : 'approx';
            return found.length === 1 ? {entry, status, key: found[0] as string} : {entry, status: 'ambiguous', tied: [...found]};
        }
        let best = 0;
        let bestKeys = new Set<string>();
        for (const variant of variants) {
            const name = normalizeName(variant);
            if (!name) {
                continue;
            }
            for (const t of titles) {
                const score = similarity(name, t.name);
                if (score < FuzzyThreshold || score < best) {
                    continue;
                }
                if (score > best) {
                    bestKeys = new Set();
                }
                best = score;
                bestKeys.add(t.key);
            }
        }
        if (bestKeys.size === 1) {
            return {entry, status: 'suggested', suggestion: [...bestKeys][0] as string};
        }
        if (bestKeys.size > 1) {
            return {entry, status: 'ambiguous', tied: [...bestKeys]};
        }
        return {entry, status: 'missing'};
    });
}

export interface MatchCounts {
    exact: number;
    approx: number;
    suggested: number;
    /** Ambiguous and missing entries. */
    missing: number;
}

export type ResolvedStatus = MatchStatus | 'manual' | 'skipped';

export interface ResolvedEntry {
    entry: string;
    status: ResolvedStatus;
    /** The song the entry will be added as; undefined when it is left out. */
    key?: string;
    match: EntryMatch;
}

/**
 * Applies the user's choices to the matches: a string is a song picked (or a suggestion accepted),
 * null skips the entry. Exact and approximate matches are used as they are; suggestions are not.
 * A choice of a song that is no longer available is ignored.
 */
export function resolveEntries(
    matches: ReadonlyArray<EntryMatch>,
    choiceOf: (index: number) => string | null | undefined,
    isAvailable: (key: string) => boolean,
): Array<ResolvedEntry> {
    return matches.map((match, i): ResolvedEntry => {
        const choice = choiceOf(i);
        if (choice === null) {
            return {entry: match.entry, status: 'skipped', match};
        }
        if (choice !== undefined && isAvailable(choice)) {
            return {entry: match.entry, status: 'manual', key: choice, match};
        }
        if (match.key !== undefined) {
            return {entry: match.entry, status: match.status, key: match.key, match};
        }
        return {entry: match.entry, status: match.status, match};
    });
}

export function countResolved(entries: ReadonlyArray<ResolvedEntry>): MatchCounts {
    const c: MatchCounts = {exact: 0, approx: 0, suggested: 0, missing: 0};
    for (const e of entries) {
        if (e.status === 'exact' || e.status === 'manual') {
            c.exact++;
        } else if (e.status === 'approx') {
            c.approx++;
        } else if (e.status === 'suggested') {
            c.suggested++;
        } else {
            c.missing++;
        }
    }
    return c;
}
