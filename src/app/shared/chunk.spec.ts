import {chunk, dedupeForUpload} from './chunk';

describe('chunk', () => {
    it('splits into chunks with a shorter last one', () => {
        expect(chunk([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    });

    it('returns no chunks for an empty list and rejects a bad size', () => {
        expect(chunk([], 4)).toEqual([]);
        expect(() => chunk([1], 0)).toThrow();
    });
});

describe('dedupeForUpload', () => {
    it('drops songs equal to an existing one in both title and source, and repeats within the input', () => {
        const existing = [{title: 'Alfa', source: '[C]alfa'}];
        const result = dedupeForUpload(
            [
                {title: 'Alfa', source: '[C]alfa'},
                {title: 'Alfa', source: '[C]alfa jiná'},
                {title: 'Beta', source: '[C]beta'},
                {title: 'Beta', source: '[C]beta'},
                {title: 'Gama', source: '[C]alfa'},
            ],
            existing,
        );
        expect(result.map((s) => `${s.title}|${s.source}`)).toEqual(['Alfa|[C]alfa jiná', 'Beta|[C]beta', 'Gama|[C]alfa']);
    });
});
