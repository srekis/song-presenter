import {describe, expect, it} from 'vitest';
import {type FitOptions, fitToPage} from './fit.js';

const LineHeight = 1.4;

/** Synthetic model: content height = lines * fontSize * 1.4 / columns (+ column gap overhead). */
function model(lines: number, height: number, overheadPerColumn = 0) {
    const calls: Array<[number, number]> = [];
    const measure = (fontSize: number, columns: number): boolean => {
        calls.push([fontSize, columns]);
        return (lines * fontSize * LineHeight) / columns + overheadPerColumn * columns <= height;
    };
    return {measure, calls};
}

const options: FitOptions = {minFontSize: 10, maxFontSize: 64, maxColumns: 3};

/** Brute force reference: largest grid size that fits for the given column count. */
function bruteForce(measure: (s: number, c: number) => boolean, columns: number, o: FitOptions) {
    const step = o.step ?? 0.5;
    let best: number | undefined;
    for (let s = o.minFontSize; s <= o.maxFontSize + 1e-9; s += step) {
        if (measure(s, columns)) {
            best = s;
        }
    }
    return best;
}

describe('fitToPage: success', () => {
    it('returns the largest fitting size with one column when that is enough', () => {
        // width-limited song: extra columns do not help, only the font size matters
        const measure = (fontSize: number) => fontSize <= 19;
        const result = fitToPage(measure, options);
        expect(result).toEqual({fontSize: 19, columns: 1, fits: true});
        expect(result.fontSize).toBe(bruteForce(measure, 1, options));
    });

    it('matches brute force for different line counts and heights', () => {
        for (const [lines, height] of [
            [41, 845],
            [67, 612],
            [31, 733],
            [58, 845],
        ] as const) {
            const {measure} = model(lines, height);
            const result = fitToPage(measure, options);
            expect(result.fits).toBe(true);
            const expected = bruteForce(measure, result.columns, options);
            expect(result.fontSize).toBe(expected);
            // the next size up must not fit
            expect(measure(result.fontSize + 0.5, result.columns)).toBe(false);
        }
    });

    it('chooses more columns when the font size gain is big enough', () => {
        // 1 column: 67 lines in 612 px -> 6.5px (below min 10, no fit); 2 columns -> 13px; 3 columns -> 19.5px
        const {measure} = model(67, 612);
        const result = fitToPage(measure, options);
        expect(result).toEqual({fontSize: 19.5, columns: 3, fits: true});
    });

    it('prefers fewer columns when the gain is below minGain', () => {
        // lines 41, height 845: 1 col -> 14.5, 2 cols -> 29, 3 cols -> 44
        const {measure} = model(41, 845);
        const strict = fitToPage(measure, {...options, minGain: 3.5});
        expect(strict.columns).toBe(1);
        expect(strict.fontSize).toBe(14.5);
        const relaxed = fitToPage(measure, {...options, minGain: 1.1});
        expect(relaxed.columns).toBe(3);
        expect(relaxed.fontSize).toBe(44);
    });

    it('keeps two columns when the third column gains less than minGain', () => {
        // a width limit makes 3 columns only slightly better than 2 (21 vs 19.5)
        const measure = (fontSize: number, columns: number) =>
            (53 * fontSize * LineHeight) / columns <= 731 && (columns < 3 || fontSize <= 21);
        const two = bruteForce(measure, 2, options) ?? Number.NaN;
        const three = bruteForce(measure, 3, options) ?? Number.NaN;
        expect(three).toBeGreaterThan(two);
        expect(three).toBeLessThan(two * 1.1);
        expect(fitToPage(measure, options)).toEqual({fontSize: two, columns: 2, fits: true});
    });

    it('honours a custom step', () => {
        const measure = (fontSize: number) => fontSize <= 19;
        const result = fitToPage(measure, {...options, step: 2});
        expect(result.fontSize % 2).toBe(0);
        expect(result.fontSize).toBe(18);
    });

    it('works with a single column limit', () => {
        const {measure} = model(41, 845);
        const result = fitToPage(measure, {...options, maxColumns: 1});
        expect(result).toEqual({fontSize: 14.5, columns: 1, fits: true});
    });
});

describe('fitToPage: edge cases', () => {
    it('short-circuits at the maximum size with one column', () => {
        const {measure, calls} = model(7, 845);
        const result = fitToPage(measure, options);
        expect(result).toEqual({fontSize: 64, columns: 1, fits: true});
        expect(calls.every(([, columns]) => columns === 1)).toBe(true);
        expect(calls.length).toBeLessThanOrEqual(2);
    });

    it('returns minFontSize and fits=false when nothing fits', () => {
        const {measure} = model(197, 612);
        expect(fitToPage(measure, options)).toEqual({fontSize: 10, columns: 1, fits: false});
    });

    it('returns the minimum when it fits exactly and nothing larger does', () => {
        const measure = (fontSize: number) => fontSize <= 10;
        expect(fitToPage(measure, options)).toEqual({fontSize: 10, columns: 1, fits: true});
    });

    it('handles min equal to max', () => {
        const fits = fitToPage(() => true, {minFontSize: 12, maxFontSize: 12, maxColumns: 2});
        expect(fits).toEqual({fontSize: 12, columns: 1, fits: true});
        const noFit = fitToPage(() => false, {minFontSize: 12, maxFontSize: 12, maxColumns: 2});
        expect(noFit).toEqual({fontSize: 12, columns: 1, fits: false});
    });

    it('uses more columns when one column does not fit at all', () => {
        const {measure} = model(113, 612); // 1 col: 3.9px, 2 cols: 7.7px, 3 cols: 11.6px
        const result = fitToPage(measure, options);
        expect(result.columns).toBe(3);
        expect(result.fontSize).toBe(bruteForce(measure, 3, options));
    });

    it('keeps the number of measure calls small', () => {
        const {measure, calls} = model(41, 845);
        fitToPage(measure, options);
        // range 54px / 0.5 = 108 steps -> about 7 probes per column count
        expect(calls.length).toBeLessThanOrEqual(3 * (Math.ceil(Math.log2(109)) + 2));
        expect(calls.length).toBeLessThan(108);
    });

    it.each([
        [{...options, minFontSize: 70}],
        [{...options, minFontSize: 0}],
        [{...options, minFontSize: Number.NaN}],
        [{...options, maxColumns: 0}],
        [{...options, maxColumns: 2.5}],
        [{...options, step: 0}],
        [{...options, step: -1}],
        [{...options, minGain: 0.9}],
    ])('throws RangeError for invalid options %#', (invalid) => {
        expect(() => fitToPage(() => true, invalid)).toThrow(RangeError);
    });
});
