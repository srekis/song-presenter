import {parseSpt} from '@song-presenter/core';
import {t} from './i18n/i18n';
import type {Playlist, SongEntry, StoredSong} from './models';

/** Strips diacritics and case so that "Nocni" finds "Noční". */
export function normalize(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
}

/** Title of a song without `{title:}`; in the active language at the time it is assigned. */
export function defaultTitle(): string {
    return t('untitled');
}

/** Source of a freshly created song, in the active language. */
export function newSongSource(): string {
    return t('newSongSource');
}

/** Title (from `{title:}`, else the fallback) and subtitle of a source. */
export function describeSong(source: string, fallbackTitle = ''): {title: string; subtitle?: string} {
    const {title, subtitle} = parseSpt(source, fallbackTitle);
    return {title: title.trim() || defaultTitle(), subtitle: subtitle?.trim() || undefined};
}

/** Builds a list entry whose title and subtitle are derived from the source. */
export function toEntry(id: string, source: string, demo: boolean, fallbackTitle?: string): SongEntry {
    return {id, source, demo, ...describeSong(source, fallbackTitle)};
}

const byTitle = (a: SongEntry, b: SongEntry): number => a.title.localeCompare(b.title, 'cs');

/** Demo songs overridden/hidden by stored records plus user songs, sorted by title. */
export function mergeSongs(demos: Array<SongEntry>, stored: Array<StoredSong>): Array<SongEntry> {
    const byId = new Map(stored.map((s) => [s.id, s]));
    const demoIds = new Set(demos.map((d) => d.id));
    const merged: Array<SongEntry> = [];
    for (const demo of demos) {
        const override = byId.get(demo.id);
        if (!override) {
            merged.push(demo);
        } else if (!override.hidden) {
            merged.push(toEntry(demo.id, override.source, true, override.title));
        }
    }
    for (const s of stored) {
        if (!(demoIds.has(s.id) || s.hidden)) {
            merged.push(toEntry(s.id, s.source, false, s.title));
        }
    }
    return merged.sort(byTitle);
}

const SearchCacheLimit = 5000;
const searchTexts = new Map<string, string>();

/** Lowercase, diacritics-free lyrics of a source: chords in [brackets] and {directive} lines removed. */
function searchableText(source: string): string {
    let text = searchTexts.get(source);
    if (text === undefined) {
        text = normalize(source.replace(/^\s*\{[^}]*\}\s*$/gm, '').replace(/\[[^\]]*\]/g, ''));
        if (searchTexts.size >= SearchCacheLimit) {
            searchTexts.clear();
        }
        searchTexts.set(source, text);
    }
    return text;
}

/** Songs of a playlist in playlist order (or all songs), filtered by a query matching title, subtitle or lyrics. */
export function visibleSongs(songs: Array<SongEntry>, playlist: Playlist | undefined, query: string): Array<SongEntry> {
    const byId = new Map(songs.map((s) => [s.id, s]));
    const base = playlist ? playlist.songIds.map((id) => byId.get(id)).filter((s): s is SongEntry => !!s) : songs;
    const q = normalize(query.trim());
    return q ? base.filter((s) => normalize(`${s.title}\n${s.subtitle ?? ''}`).includes(q) || searchableText(s.source).includes(q)) : base;
}

/** File name for exporting: slugified title without diacritics, `pisen` when nothing remains. */
export function exportFileName(title: string): string {
    const slug = normalize(title)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${slug || t('fileNameSong')}.spt`;
}
