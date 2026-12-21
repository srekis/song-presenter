import { decodeBytes, fallbackTitleOf, normalizeSource, RawFile } from './import-validation';

export const MAX_PLAYLIST_NAME = 100;
export const MAX_PLAYLIST_ENTRIES = 500;

/** A SongBook playlist export: the first line is the name, every other line one song file name. */
export interface ParsedPlaylist {
  /** Position in the selection; stable key for the list. */
  id: number;
  fileName: string;
  name: string;
  entries: string[];
  /** Repeated entries dropped from the file. */
  duplicates: number;
  warnings: string[];
  /** A playlist with an error cannot be imported. */
  error?: string;
}

const TEXT = {
  unreadable: 'Soubor se nepodařilo přečíst',
  badEncoding: 'Neplatné kódování znaků',
  empty: 'Prázdný soubor',
  tooMany: `Playlist má víc než ${MAX_PLAYLIST_ENTRIES} položek`,
  nameTooLong: `Název zkrácen na ${MAX_PLAYLIST_NAME} znaků`,
  recoded: 'Kódování převedeno z Windows-1250',
};

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Pure parser of one `.lst` file (UTF-8 with or without BOM, else Windows-1250; any line ends). */
export function parsePlaylistFile(id: number, file: RawFile): ParsedPlaylist {
  const base: ParsedPlaylist = {
    id,
    fileName: file.fileName,
    name: fallbackTitleOf(file.fileName),
    entries: [],
    duplicates: 0,
    warnings: [],
  };
  if (file.readError !== undefined || !file.bytes) {
    return { ...base, error: file.readError || TEXT.unreadable };
  }
  const decoded = decodeBytes(file.bytes);
  if (decoded.failed) return { ...base, error: TEXT.badEncoding };
  if (decoded.recoded) base.warnings.push(TEXT.recoded);

  const lines = normalizeSource(decoded.text)
    .source.split('\n')
    .map(collapse)
    .filter((line) => line !== '');
  const [first, ...rest] = lines;
  if (first === undefined) return { ...base, error: TEXT.empty };

  let name = first;
  if (name.length > MAX_PLAYLIST_NAME) {
    name = name.slice(0, MAX_PLAYLIST_NAME).trimEnd();
    base.warnings.push(TEXT.nameTooLong);
  }
  const entries: string[] = [];
  const seen = new Set<string>();
  for (const line of rest) {
    if (seen.has(line)) continue;
    seen.add(line);
    entries.push(line);
  }
  const duplicates = rest.length - entries.length;
  if (duplicates > 0) base.warnings.push(`Odstraněno duplicitních položek: ${duplicates}`);
  const parsed = { ...base, name, entries, duplicates };
  return entries.length > MAX_PLAYLIST_ENTRIES ? { ...parsed, error: TEXT.tooMany } : parsed;
}

/** SongBook's pseudo list that contains every song; not worth importing as a playlist. */
export function isAllSongsList(name: string): boolean {
  return /^[\s-]*v[sš]echny\s+skladby[\s-]*$/i.test(name.normalize('NFC'));
}
