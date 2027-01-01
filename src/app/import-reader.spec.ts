import {readFiles} from './import-reader';

describe('readFiles', () => {
    it('reads the bytes of supported files in order and reports progress', async () => {
        const files = Array.from({length: 19}, (_, i) => new File([`{title: Píseň ${i * 7}}`], `s${i}.pro`));
        const progress: Array<number> = [];
        const out = await readFiles(files, (done) => progress.push(done));
        expect(out.map((f) => f.fileName)).toEqual(files.map((f) => f.name));
        expect(new TextDecoder().decode(out[11]?.bytes)).toBe('{title: Píseň 77}');
        expect(progress).toEqual([8, 16, 19]);
    });

    it('does not read unsupported files', async () => {
        const file = new File(['x'], 'obrazek.png');
        const spy = vi.spyOn(file, 'arrayBuffer');
        expect(await readFiles([file])).toEqual([{fileName: 'obrazek.png'}]);
        expect(spy).not.toHaveBeenCalled();
    });

    it('reads playlist files', async () => {
        const [out] = await readFiles([new File(['Mše\nGloria'], 'Mše.lst')]);
        expect(new TextDecoder().decode(out?.bytes)).toBe('Mše\nGloria');
    });

    it('turns a failing read into a readError without losing the other files', async () => {
        const bad = new File(['x'], 'bad.pro');
        vi.spyOn(bad, 'arrayBuffer').mockRejectedValue(new Error('denied'));
        const out = await readFiles([bad, new File(['ok'], 'good.pro')]);
        expect(out[0]).toEqual({fileName: 'bad.pro', readError: 'denied'});
        expect(out[1]?.bytes).toBeInstanceOf(Uint8Array);
    });

    it('refuses oversized files without reading them', async () => {
        const big = new File([new Uint8Array(1_000_001)], 'big.pro');
        const spy = vi.spyOn(big, 'arrayBuffer');
        const [out] = await readFiles([big]);
        expect(out?.readError).toBe('Soubor je příliš velký');
        expect(spy).not.toHaveBeenCalled();
    });
});
