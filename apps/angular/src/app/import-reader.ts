import {t} from './i18n/i18n';
import {isPlaylistFileName, isSupportedFileName, type RawFile} from './import-validation';

/** Files above this size are not read (a song is at most ~100 kB of text). */
export const MaxReadBytes = 1_000_000;
const Batch = 8;

/**
 * Reads files in small parallel batches so the UI stays responsive. Unsupported extensions (songs and `.lst` playlists are supported) are
 * not read at all; a failing file yields `readError` instead of aborting the whole selection.
 */
export async function readFiles(files: ReadonlyArray<File>, onProgress?: (done: number, total: number) => void): Promise<Array<RawFile>> {
    const out: Array<RawFile> = [];
    for (let i = 0; i < files.length; i += Batch) {
        const batch = files.slice(i, i + Batch);
        out.push(...(await Promise.all(batch.map(readOne))));
        onProgress?.(out.length, files.length);
    }
    return out;
}

async function readOne(file: File): Promise<RawFile> {
    if (!(isSupportedFileName(file.name) || isPlaylistFileName(file.name))) {
        return {fileName: file.name};
    }
    if (file.size > MaxReadBytes) {
        return {fileName: file.name, readError: t('fileTooLarge')};
    }
    try {
        return {fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer())};
    } catch (error) {
        return {fileName: file.name, readError: error instanceof Error ? error.message : undefined};
    }
}
