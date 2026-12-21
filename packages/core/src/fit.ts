export interface FitOptions {
    /** Smallest font size to try, in px. */
    minFontSize: number;
    /** Largest font size to try, in px. */
    maxFontSize: number;
    /** Largest number of columns to try (columns 1..maxColumns). */
    maxColumns: number;
    /** Font size resolution in px. Default 0.5. */
    step?: number;
    /** An extra column is chosen only if it raises the font size by at least this factor. Default 1.1. */
    minGain?: number;
}

export interface FitResult {
    fontSize: number;
    columns: number;
    /** False when even minFontSize with one column does not fit (the caller may allow scrolling). */
    fits: boolean;
}

/** Must return true when the whole song fits the available area at the given font size and column count. */
export type FitMeasure = (fontSize: number, columns: number) => boolean;

const Epsilon = 1e-9;

function validate(options: FitOptions, step: number, minGain: number): void {
    const {minFontSize, maxFontSize, maxColumns} = options;
    if (!(Number.isFinite(minFontSize) && Number.isFinite(maxFontSize)) || minFontSize <= 0) {
        throw new RangeError('Font sizes must be finite positive numbers');
    }
    if (minFontSize > maxFontSize) {
        throw new RangeError('minFontSize must not be greater than maxFontSize');
    }
    if (!Number.isInteger(maxColumns) || maxColumns < 1) {
        throw new RangeError('maxColumns must be an integer >= 1');
    }
    if (!Number.isFinite(step) || step <= 0) {
        throw new RangeError('step must be a positive number');
    }
    if (!Number.isFinite(minGain) || minGain < 1) {
        throw new RangeError('minGain must be a number >= 1');
    }
}

/**
 * Finds the largest font size and the best column count at which the song fits one page.
 * Assumes `measure` is monotonic in font size for a fixed column count.
 * Fewer columns are preferred: more columns win only when the font size grows by `minGain`.
 */
export function fitToPage(measure: FitMeasure, options: FitOptions): FitResult {
    const step = options.step ?? 0.5;
    const minGain = options.minGain ?? 1.1;
    validate(options, step, minGain);
    const {minFontSize, maxFontSize, maxColumns} = options;

    const maxIndex = Math.floor((maxFontSize - minFontSize) / step + Epsilon);
    const sizeAt = (index: number): number => minFontSize + index * step;

    let best: FitResult | undefined;

    for (let columns = 1; columns <= maxColumns; columns++) {
        // Lowest index worth checking: for extra columns it must beat the best so far by minGain.
        let lo = 0;
        if (best) {
            const needed = Math.ceil((best.fontSize * minGain - minFontSize) / step - Epsilon);
            lo = Math.max(0, needed);
            if (lo > maxIndex) {
                continue;
            }
        }
        if (!measure(sizeAt(lo), columns)) {
            continue;
        }

        let hi = maxIndex;
        if (columns === 1 && lo < hi && measure(sizeAt(hi), columns)) {
            return {fontSize: sizeAt(hi), columns: 1, fits: true};
        }
        if (columns === 1 && lo < hi) {
            hi -= 1; // maxIndex is known not to fit
        }
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (measure(sizeAt(mid), columns)) {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        best = {fontSize: sizeAt(lo), columns, fits: true};
        if (columns === 1 && lo === maxIndex) {
            return best;
        }
    }

    return best ?? {fontSize: minFontSize, columns: 1, fits: false};
}
