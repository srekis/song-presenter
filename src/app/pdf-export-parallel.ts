import type {SongEntry} from './models';
import type {RenderedPage} from './song-pdf-render';

interface RenderChunkRequest {
    id: number;
    songs: Array<SongEntry>;
    uppercase: boolean;
    scale: number;
}

interface RenderChunkProgress {
    id: number;
    kind: 'progress';
    done: number;
    total: number;
}

interface RenderChunkResult {
    id: number;
    kind: 'result';
    pages: Array<string>;
}

interface RenderChunkError {
    id: number;
    kind: 'error';
    message: string;
}

type WorkerResponse = RenderChunkProgress | RenderChunkResult | RenderChunkError;

function chunkArray<T>(items: Array<T>, chunks: number): Array<Array<T>> {
    const result: Array<Array<T>> = [];
    const base = Math.floor(items.length / chunks);
    const remainder = items.length % chunks;
    let start = 0;
    for (let i = 0; i < chunks; i++) {
        const size = base + (i < remainder ? 1 : 0);
        result.push(items.slice(start, start + size));
        start += size;
    }
    return result;
}

export async function renderPagesInParallel(
    songs: Array<SongEntry>,
    uppercase: boolean,
    scale: number,
    onProgress?: (done: number, total: number) => void,
    workerLimit?: number,
): Promise<Array<string>> {
    const limit = workerLimit ?? Math.min(5, globalThis.navigator?.hardwareConcurrency ?? 4);
    const maxWorkers = Math.min(Math.max(1, limit), songs.length);
    const chunks = chunkArray(songs, maxWorkers);
    const progress = new Array<number>(chunks.length).fill(0);
    const results = new Array<Array<string>>(chunks.length);

    const report = (): void => {
        const done = progress.reduce((a, b) => a + b, 0);
        onProgress?.(done, songs.length);
    };

    await Promise.all(
        chunks.map(
            (chunk, index) =>
                new Promise<void>((resolve, reject) => {
                    let worker: Worker;
                    try {
                        worker = new Worker(new URL('./pdf-render.worker.ts', import.meta.url), {type: 'module'});
                    } catch (err) {
                        reject(err);
                        return;
                    }
                    const cleanup = (): void => {
                        worker.terminate();
                    };
                    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
                        const msg = event.data;
                        if (msg.kind === 'progress') {
                            progress[index] = msg.done;
                            report();
                        } else if (msg.kind === 'result') {
                            progress[index] = chunk.length;
                            results[index] = msg.pages;
                            cleanup();
                            resolve();
                        } else {
                            cleanup();
                            reject(new Error(msg.message));
                        }
                    };
                    worker.onerror = (event) => {
                        cleanup();
                        reject(new Error(event.message || 'PDF render worker failed'));
                    };
                    const req: RenderChunkRequest = {id: index, songs: chunk, uppercase, scale};
                    worker.postMessage(req);
                }),
        ),
    );

    return results.flat();
}

export async function renderPagesSequentially(
    songs: Array<SongEntry>,
    uppercase: boolean,
    scale: number,
    onProgress?: (done: number, total: number) => void,
): Promise<Array<string>> {
    const {renderSongPage} = await import('./song-pdf-render');
    const pages: Array<string> = [];
    for (let i = 0; i < songs.length; i++) {
        const page: RenderedPage = await renderSongPage(songs[i] as SongEntry, uppercase, scale);
        pages.push(page.jpegDataUrl);
        onProgress?.(i + 1, songs.length);
    }
    return pages;
}
