import { parseSpt } from '@song-presenter/core';
import { DEFAULT_TITLE } from './song-utils';

/** Same limits as the shared-library write rules (see shared/write-plans.ts). */
export const MAX_IMPORT_SOURCE = 100_000;
export const MAX_IMPORT_TITLE = 200;

export const SUPPORTED_EXTENSIONS = ['.pro', '.spt', '.txt', '.cho', '.chordpro'] as const;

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
  issues: ImportIssue[];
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

const TEXT = {
  unreadable: 'Soubor se nepodařilo přečíst',
  unsupported: 'Nepodporováno',
  empty: 'Prázdný soubor',
  tooLong: `Píseň je delší než ${MAX_IMPORT_SOURCE} znaků`,
  titleTooLong: `Název je delší než ${MAX_IMPORT_TITLE} znaků`,
  badEncoding: 'Neplatné kódování znaků',
  noLyrics: 'Žádný text písně',
  recoded: 'Kódování převedeno z Windows-1250',
  controlChars: 'Odstraněny řídicí znaky',
  noChords: 'Bez akordů',
  noTitle: 'Název z názvu souboru',
  noise: 'Možná kopie nebo šablona',
  exists: 'Píseň se stejným názvem už existuje',
  exactDuplicate: 'Přesný duplikát',
  sameTitle: 'Stejný název, jiný obsah',
};

const NOISE_NAME = /conflicted copy|template|^copy \(/i;
const CONFLICT_SUFFIX = /\s*\([^()]*conflicted copy[^()]*\)\s*$/i;
// Everything below U+0020 except tab and LF (CR is converted before), plus DEL.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/** Issues that make a valid song start unselected. */
const DESELECTING: readonly IssueCode[] = ['noise-name', 'exists', 'exact-duplicate'];

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot).toLowerCase() : '';
}

export function isSupportedFileName(fileName: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(extensionOf(fileName));
}

export const PLAYLIST_EXTENSION = '.lst';

/** SongBook playlist export; handled by `parsePlaylistFile`, not as a song. */
export function isPlaylistFileName(fileName: string): boolean {
  return extensionOf(fileName) === PLAYLIST_EXTENSION;
}

/** File name without its extension and without a trailing `(… conflicted copy YYYY-MM-DD)`. */
export function fallbackTitleOf(fileName: string): string {
  const ext = extensionOf(fileName);
  const base = ext ? fileName.slice(0, fileName.length - ext.length) : fileName;
  return base.replace(CONFLICT_SUFFIX, '').replace(/\s+/g, ' ').trim();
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
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: text.replace(/^\uFEFF/, ''), recoded: false, failed: false };
  } catch {
    const text = new TextDecoder('windows-1250').decode(bytes);
    return { text: text.replace(/^\uFEFF/, ''), recoded: true, failed: text.includes('\uFFFD') };
  }
}

/** CRLF/CR to LF, control characters (except tab and LF) removed; all else kept exactly. */
export function normalizeSource(text: string): { source: string; removedControls: number } {
  const lf = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let removed = 0;
  const source = lf.replace(CONTROL_CHARS, () => {
    removed++;
    return '';
  });
  return { source, removedControls: removed };
}

const issue = (code: IssueCode, severity: ImportIssue['severity'], text: string): ImportIssue => ({
  code,
  severity,
  text,
});

function finish(
  id: number,
  fileName: string,
  title: string,
  source: string,
  issues: ImportIssue[],
  subtitle?: string,
): ImportItem {
  const hasError = issues.some((i) => i.severity === 'error');
  const status: ImportStatus = hasError ? 'error' : issues.length ? 'warning' : 'ok';
  const item: ImportItem = {
    id,
    fileName,
    title,
    source,
    status,
    issues,
    selectable: !hasError,
    defaultSelected: !hasError && !issues.some((i) => DESELECTING.includes(i.code)),
  };
  if (subtitle) item.subtitle = subtitle;
  return item;
}

function fail(id: number, file: RawFile, code: IssueCode, text: string): ImportItem {
  return finish(id, file.fileName, fallbackTitleOf(file.fileName), '', [
    issue(code, 'error', text),
  ]);
}

/** Validates one file on its own (duplicates are handled by `markDuplicates`). */
export function analyzeFile(id: number, file: RawFile): ImportItem {
  if (!isSupportedFileName(file.fileName)) return fail(id, file, 'unsupported', TEXT.unsupported);
  if (file.readError !== undefined || !file.bytes) {
    return fail(id, file, 'unreadable', file.readError || TEXT.unreadable);
  }

  const issues: ImportIssue[] = [];
  const decoded = decodeBytes(file.bytes);
  if (decoded.failed) return fail(id, file, 'bad-encoding', TEXT.badEncoding);
  if (decoded.recoded) issues.push(issue('recoded', 'warning', TEXT.recoded));

  const { source: normalised, removedControls } = normalizeSource(decoded.text);
  if (removedControls > 0) {
    issues.push(issue('control-chars', 'warning', `${TEXT.controlChars} (${removedControls})`));
  }
  const fallback = fallbackTitleOf(file.fileName) || DEFAULT_TITLE;
  const base = (code: IssueCode, text: string) =>
    finish(id, file.fileName, fallback, '', [...issues, issue(code, 'error', text)]);

  if (normalised.trim() === '') return base('empty', TEXT.empty);

  const hasTitle = parseSpt(normalised).title.trim() !== '';
  const source = hasTitle
    ? normalised
    : `{title: ${fallback.replace(/[\r\n]+/g, ' ')}}\n${normalised}`;
  if (source.length > MAX_IMPORT_SOURCE) return base('too-long', TEXT.tooLong);

  const song = parseSpt(source, fallback);
  const title = song.title.trim() || fallback;
  if (title.length > MAX_IMPORT_TITLE) return base('title-too-long', TEXT.titleTooLong);

  const lyrics = song.lines.flatMap((l) => (l.kind === 'lyrics' ? [l] : []));
  if (!lyrics.some((l) => l.segments.some((s) => s.text.trim() !== ''))) {
    return finish(id, file.fileName, title, '', [
      ...issues,
      issue('no-lyrics', 'error', TEXT.noLyrics),
    ]);
  }
  if (!lyrics.some((l) => l.segments.some((s) => s.chord !== undefined))) {
    issues.push(issue('no-chords', 'warning', TEXT.noChords));
  }
  if (!hasTitle) issues.push(issue('no-title', 'warning', TEXT.noTitle));
  if (NOISE_NAME.test(file.fileName)) issues.push(issue('noise-name', 'warning', TEXT.noise));

  return finish(id, file.fileName, title, source, issues, song.subtitle?.trim() || undefined);
}

/** Adds duplicate warnings against the target library and within the batch (later files). */
export function markDuplicates(
  items: ImportItem[],
  existingTitles: Iterable<string>,
): ImportItem[] {
  const existing = new Set([...existingTitles].map(titleKey));
  const seen = new Map<string, Set<string>>();
  return items.map((item) => {
    if (item.status === 'error') return item;
    const key = titleKey(item.title);
    const extra: ImportIssue[] = [];
    if (existing.has(key)) extra.push(issue('exists', 'warning', TEXT.exists));
    const sources = seen.get(key);
    if (sources) {
      extra.push(
        sources.has(item.source)
          ? issue('exact-duplicate', 'warning', TEXT.exactDuplicate)
          : issue('same-title', 'warning', TEXT.sameTitle),
      );
      sources.add(item.source);
    } else {
      seen.set(key, new Set([item.source]));
    }
    if (!extra.length) return item;
    return finish(
      item.id,
      item.fileName,
      item.title,
      item.source,
      [...item.issues, ...extra],
      item.subtitle,
    );
  });
}

/** Full validation of a selection against the titles already in the target library. */
export function validateImport(files: RawFile[], existingTitles: Iterable<string>): ImportItem[] {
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

export function countByStatus(items: readonly ImportItem[]): ImportCounts {
  const counts: ImportCounts = { total: items.length, ok: 0, warning: 0, error: 0 };
  for (const item of items) counts[item.status]++;
  return counts;
}
