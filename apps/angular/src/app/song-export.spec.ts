import type {SongEntry} from './models';
import {exportSongsAsPdf} from './song-export';

const song = (id: string, title: string): SongEntry => ({
    id,
    title,
    source: `{title: ${title}}\n[C]Hello [G]world`,
    demo: false,
});

describe('exportSongsAsPdf', () => {
    it('renders one PDF page per song and reports progress/timings', async () => {
        const save = vi.fn();
        const addImage = vi.fn();
        const addPage = vi.fn();
        const ctor = vi.fn().mockImplementation(function (this: unknown) {
            return {addImage, addPage, save};
        });
        const toDataURL = vi.fn(() => 'data:image/jpeg;base64,xxx');
        const html2canvas = vi.fn(async () => ({toDataURL}) as unknown as HTMLCanvasElement);
        const progress: Array<string> = [];

        const timings = await exportSongsAsPdf(
            [song('1', 'One'), song('2', 'Two')],
            false,
            {jsPDF: ctor as never, html2canvas},
            (done, total) => progress.push(`${done}/${total}`),
        );

        expect(ctor).toHaveBeenCalledOnce();
        expect(html2canvas).toHaveBeenCalledTimes(2);
        expect(addPage).toHaveBeenCalledOnce();
        expect(addImage).toHaveBeenCalledTimes(2);
        expect(save).toHaveBeenCalledOnce();
        expect(progress).toEqual(['1/2', '2/2']);
        expect(timings.pages).toHaveLength(2);
        expect(timings.totalMs).toBeGreaterThanOrEqual(0);
    });
});
