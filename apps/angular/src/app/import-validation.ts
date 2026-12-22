import {parseSpt} from '@song-presenter/core';
import type {MessageKey} from './i18n/cs';
import {t} from './i18n/i18n';
import {defaultTitle} from './song-utils';

/** Same limits as the shared-library write rules (see shared/write-plans.ts). */
export const MaxImportSource = 100_000;
export const MaxImportTitle = 200;

export const SupportedExtensions = ['.pro', '.spt', '.txt', '.cho', '.chordpro'] as const;

export type IssueCode =
    | 'unreadable'
    | 'unsupported'
    | 'empty'
    | 'too-long'
    | 'title-too-long'
    | 'bad-encoding'
    | 'no-lyrics'
    | 'recoded'
    | 'control-chars'
    | 'no-chords'
    | 'no-title'
    | 'noise-name'
    | 'exists'
    | 'exact-duplicate'
    | 'same-title';

export interface ImportIssue {
    code: IssueCode;
    severity: 'warning' | 'error';
    text: string;
}

export type ImportStatus = 'ok' | 'warning' | 'error';

export interface ImportItem {
    /** Position in the selection; stable key for the list. */
    id: number;
    fileName: string;
    title: string;
    subtitle?: string;
    /** Normalised source that would be stored (title directive prepended when missing). */
    source: string;
    status: ImportStatus;
    issues: Array<ImportIssue>;
    /** Errors cannot be imported. */
    selectable: boolean;
    defaultSelected: boolean;
}

/** A file read by the adapter: its bytes, or why they are missing. */
export interface RawFile {
    fileName: string;
    bytes?: Uint8Array;
    readError?: string;
}

/** Message of each issue, translated when the issue is created. */
const Text: Record<IssueCode, MessageKey> = {
    unreadable: 'issueUnreadable',
    unsupported: 'issueUnsupported',
    empty: 'issueEmpty',
    'too-long': 'issueTooLong',
    'title-too-long': 'issueTitleTooLong',
    'bad-encoding': 'issueBadEncoding',
    'no-lyrics': 'issueNoLyrics',
    recoded: 'issueRecoded',
    'control-chars': 'issueControlChars',
    'no-chords': 'issueNoChords',
    'no-title': 'issueNoTitle',
    'noise-name': 'issueNoise',
    exists: 'issueExists',
    'exact-duplicate': 'issueExactDuplicate',
    'same-title': 'issueSameTitle',
};

const issueText = (code: IssueCode, params?: Record<string, string | number>): string => t(Text[code], params);

const NoiseName = /conflicted copy|template|^copy \(/i;
const ConflictSuffix = /\s*\([^()]*conflicted copy[^()]*\)\s*$/i;
// Everything below U+0020 except tab and LF (CR is converted before), plus DEL.
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what gets stripped from imports
const ControlChars = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/** Issues that make a valid song start unselected. */
const Deselecting: ReadonlyArray<IssueCode> = ['noise-name', 'exists', 'exact-duplicate'];

export function extensionOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(dot).toLowerCase() : '';
}

export function isSupportedFileName(fileName: string): boolean {
    return (SupportedExtensions as ReadonlyArray<string>).includes(extensionOf(fileName));
}

export const PlaylistExtension = '.lst';

/** SongBook playlist export; handled by `parsePlaylistFile`, not as a song. */
export function isPlaylistFileName(fileName: string): boolean {
    return extensionOf(fileName) === PlaylistExtension;
}

/** File name without its extension and without a trailing `(… conflicted copy YYYY-MM-DD)`. */
export function fallbackTitleOf(fileName: string): string {
    const ext = extensionOf(fileName);
    const base = ext ? fileName.slice(0, fileName.length - ext.length) : fileName;
    return base.replace(ConflictSuffix, '').replace(/\s+/g, ' ').trim();
}

export function titleKey(title: string): string {
    return title.trim().toLowerCase();
}

export interface DecodedText {
    text: string;
    recoded: boolean;
    /** Even Windows-1250 produced replacement characters. */
    failed: boolean;
}

/** UTF-8 (BOM stripped); invalid UTF-8 falls back to Windows-1250. */
export function decodeBytes(bytes: Uint8Array): DecodedText {
    try {
        const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
        return {text: text.replace(/^\uFEFF/, ''), recoded: false, failed: false};
    } catch {
        const text = new TextDecoder('windows-1250').decode(bytes);
        return {text: text.replace(/^\uFEFF/, ''), recoded: true, failed: text.includes('\uFFFD')};
    }
}

/** CRLF/CR to LF, control characters (except tab and LF) removed; all else kept exactly. */
export function normalizeSource(text: string): {source: string; removedControls: number} {
    const lf = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    let removed = 0;
    const source = lf.replace(ControlChars, () => {
        removed++;
        return '';
    });
    return {source, removedControls: removed};
}

const issue = (code: IssueCode, severity: ImportIssue['severity'], text: string): ImportIssue => ({
    code,
    severity,
    text,
});

/** An import item before its status and selection are derived from the issues. */
interface ItemDraft {
    id: number;
    fileName: string;
    title: string;
    source: string;
    issues: Array<ImportIssue>;
    subtitle?: string;
}

function finish(draft: ItemDraft): ImportItem {
    const {id, fileName, title, source, issues, subtitle} = draft;
    const hasError = issues.some((i) => i.severity === 'error');
    let status: ImportStatus = 'ok';
    if (hasError) {
        status = 'error';
    } else if (issues.length > 0) {
        status = 'warning';
    }
    const item: ImportItem = {
        id,
        fileName,
        title,
        source,
        status,
        issues,
        selectable: !hasError,
        defaultSelected: !(hasError || issues.some((i) => Deselecting.includes(i.code))),
    };
    if (subtitle) {
        item.subtitle = subtitle;
    }
    return item;
}

function fail(id: number, file: RawFile, code: IssueCode, text: string): ImportItem {
    return finish({
        id,
        fileName: file.fileName,
        title: fallbackTitleOf(file.fileName),
        source: '',
        issues: [issue(code, 'error', text)],
    });
}

/** Validates one file on its own (duplicates are handled by `markDuplicates`). */
export function analyzeFile(id: number, file: RawFile): ImportItem {
    if (!isSupportedFileName(file.fileName)) {
        return fail(id, file, 'unsupported', issueText('unsupported'));
    }
    if (file.readError !== undefined || !file.bytes) {
        return fail(id, file, 'unreadable', file.readError || issueText('unreadable'));
    }

    const issues: Array<ImportIssue> = [];
    const decoded = decodeBytes(file.bytes);
    if (decoded.failed) {
        return fail(id, file, 'bad-encoding', issueText('bad-encoding'));
    }
    if (decoded.recoded) {
        issues.push(issue('recoded', 'warning', issueText('recoded')));
    }

    const {source: normalised, removedControls} = normalizeSource(decoded.text);
    if (removedControls > 0) {
        issues.push(issue('control-chars', 'warning', issueText('control-chars', {n: removedControls})));
    }
    const fallback = fallbackTitleOf(file.fileName) || defaultTitle();
    const base = (code: IssueCode, text: string): ImportItem =>
        finish({id, fileName: file.fileName, title: fallback, source: '', issues: [...issues, issue(code, 'error', text)]});

    if (normalised.trim() === '') {
        return base('empty', issueText('empty'));
    }

    const hasTitle = parseSpt(normalised).title.trim() !== '';
    const source = hasTitle ? normalised : `{title: ${fallback.replace(/[\r\n]+/g, ' ')}}\n${normalised}`;
    if (source.length > MaxImportSource) {
        return base('too-long', issueText('too-long', {max: MaxImportSource}));
    }

    const song = parseSpt(source, fallback);
    const title = song.title.trim() || fallback;
    if (title.length > MaxImportTitle) {
        return base('title-too-long', issueText('title-too-long', {max: MaxImportTitle}));
    }

    const lyrics = song.lines.flatMap((l) => (l.kind === 'lyrics' ? [l] : []));
    if (!lyrics.some((l) => l.segments.some((s) => s.text.trim() !== ''))) {
        return finish({
            id,
            fileName: file.fileName,
            title,
            source: '',
            issues: [...issues, issue('no-lyrics', 'error', issueText('no-lyrics'))],
        });
    }
    if (!lyrics.some((l) => l.segments.some((s) => s.chord !== undefined))) {
        issues.push(issue('no-chords', 'warning', issueText('no-chords')));
    }
    if (!hasTitle) {
        issues.push(issue('no-title', 'warning', issueText('no-title')));
    }
    if (NoiseName.test(file.fileName)) {
        issues.push(issue('noise-name', 'warning', issueText('noise-name')));
    }

    return finish({id, fileName: file.fileName, title, source, issues, subtitle: song.subtitle?.trim() || undefined});
}

/** Adds duplicate warnings against the target library and within the batch (later files). */
export function markDuplicates(items: Array<ImportItem>, existingTitles: Iterable<string>): Array<ImportItem> {
    const existing = new Set([...existingTitles].map(titleKey));
    const seen = new Map<string, Set<string>>();
    return items.map((item) => {
        if (item.status === 'error') {
            return item;
        }
        const key = titleKey(item.title);
        const extra: Array<ImportIssue> = [];
        if (existing.has(key)) {
            extra.push(issue('exists', 'warning', issueText('exists')));
        }
        const sources = seen.get(key);
        if (sources) {
            extra.push(
                sources.has(item.source)
                    ? issue('exact-duplicate', 'warning', issueText('exact-duplicate'))
                    : issue('same-title', 'warning', issueText('same-title')),
            );
            sources.add(item.source);
        } else {
            seen.set(key, new Set([item.source]));
        }
        if (!extra.length) {
            return item;
        }
        return finish({...item, issues: [...item.issues, ...extra]});
    });
}

/** Full validation of a selection against the titles already in the target library. */
export function validateImport(files: Array<RawFile>, existingTitles: Iterable<string>): Array<ImportItem> {
    return markDuplicates(
        files.map((file, i) => analyzeFile(i, file)),
        existingTitles,
    );
}

export interface ImportCounts {
    total: number;
    ok: number;
    warning: number;
    error: number;
}

export function countByStatus(items: ReadonlyArray<ImportItem>): ImportCounts {
    const counts: ImportCounts = {total: items.length, ok: 0, warning: 0, error: 0};
    for (const item of items) {
        counts[item.status]++;
    }
    return counts;
}
