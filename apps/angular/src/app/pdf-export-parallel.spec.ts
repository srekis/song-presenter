import type {SongEntry} from './models';
import {renderPagesInParallel} from './pdf-export-parallel';

interface Request {
    id: number;
    songs: Array<SongEntry>;
    uppercase: boolean;
    scale: number;
}

const song = (id: string): SongEntry => ({id, title: id, source: `{title: ${id}}\n[C]Hello`, demo: false});

function stubWorkers(fail = false): {active: () => number; maxActive: () => number; created: () => number} {
    let active = 0;
    let maxActive = 0;
    let created = 0;
    class FakeWorker {
        public onmessage: ((event: MessageEvent) => void) | null = null;
        public onerror: ((event: ErrorEvent) => void) | null = null;
        public constructor(_url: URL, _options: {type: 'module'}) {
            created++;
        }
        public postMessage(req: Request): void {
            active++;
            maxActive = Math.max(maxActive, active);
            queueMicrotask(() => {
                const emit = (data: object): void => {
                    this.onmessage?.({data} as MessageEvent);
                };
                if (fail) {
                    emit({id: req.id, kind: 'error', message: 'boom'});
                    return;
                }
                for (let i = 0; i < req.songs.length; i++) {
                    emit({id: req.id, kind: 'progress', done: i + 1, total: req.songs.length});
                }
                emit({id: req.id, kind: 'result', pages: req.songs.map((s) => `data:${s.id}`)});
                active--;
            });
        }
        public terminate(): void {
            // no-op in fake
        }
    }
    vi.stubGlobal('Worker', FakeWorker);
    return {active: () => active, maxActive: () => maxActive, created: () => created};
}

describe('renderPagesInParallel', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('renders all songs in order using at most 5 workers and reports aggregate progress', async () => {
        const workers = stubWorkers();
        const songs = Array.from({length: 12}, (_, i) => song(`Song ${i}`));
        const progress: Array<string> = [];
        const pages = await renderPagesInParallel(songs, false, 2, (done, total) => progress.push(`${done}/${total}`), 5);

        expect(pages).toEqual(songs.map((s) => `data:${s.id}`));
        expect(workers.created()).toBe(5);
        expect(workers.maxActive()).toBe(5);
        expect(progress.at(-1)).toBe('12/12');
        expect(progress).toHaveLength(12);
    });

    it('rejects when a worker fails', async () => {
        stubWorkers(true);
        await expect(renderPagesInParallel([song('A'), song('B')], false, 2)).rejects.toThrow('boom');
    });
});
