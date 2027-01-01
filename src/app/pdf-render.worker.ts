/// <reference lib="webworker" />

import type {SongEntry} from './models';
import {renderSongPage} from './song-pdf-render';

export interface RenderChunkRequest {
    id: number;
    songs: Array<SongEntry>;
    uppercase: boolean;
    scale: number;
}

export interface RenderChunkProgress {
    id: number;
    kind: 'progress';
    done: number;
    total: number;
}

export interface RenderChunkResult {
    id: number;
    kind: 'result';
    pages: Array<string>; // jpeg data URLs
}

export interface RenderChunkError {
    id: number;
    kind: 'error';
    message: string;
}

type WorkerResponse = RenderChunkProgress | RenderChunkResult | RenderChunkError;

addEventListener('message', async (event: MessageEvent<RenderChunkRequest>) => {
    const {id, songs, uppercase, scale} = event.data;
    try {
        const pages: Array<string> = [];
        for (let i = 0; i < songs.length; i++) {
            const page = await renderSongPage(songs[i] as SongEntry, uppercase, scale);
            pages.push(page.jpegDataUrl);
            const msg: RenderChunkProgress = {id, kind: 'progress', done: i + 1, total: songs.length};
            postMessage(msg satisfies WorkerResponse);
        }
        const msg: RenderChunkResult = {id, kind: 'result', pages};
        postMessage(msg satisfies WorkerResponse);
    } catch (err) {
        const msg: RenderChunkError = {id, kind: 'error', message: err instanceof Error ? err.message : String(err)};
        postMessage(msg satisfies WorkerResponse);
    }
});
