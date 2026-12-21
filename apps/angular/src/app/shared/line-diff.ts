export interface DiffLine {
    type: 'same' | 'add' | 'del';
    text: string;
}

const MaxCells = 4_000_000;

/** Simple line diff (LCS); `del` lines exist only in `a`, `add` lines only in `b`. */
export function diffLines(a: string, b: string): Array<DiffLine> {
    const left = a.split('\n');
    const right = b.split('\n');
    let start = 0;
    while (start < left.length && start < right.length && left[start] === right[start]) {
        start++;
    }
    let endL = left.length;
    let endR = right.length;
    while (endL > start && endR > start && left[endL - 1] === right[endR - 1]) {
        endL--;
        endR--;
    }
    const head = left.slice(0, start).map((text): DiffLine => ({type: 'same', text}));
    const tail = left.slice(endL).map((text): DiffLine => ({type: 'same', text}));
    const x = left.slice(start, endL);
    const y = right.slice(start, endR);
    return [...head, ...diffMiddle(x, y), ...tail];
}

function diffMiddle(x: Array<string>, y: Array<string>): Array<DiffLine> {
    const del = (t: string): DiffLine => ({type: 'del', text: t});
    const add = (t: string): DiffLine => ({type: 'add', text: t});
    if (x.length === 0) {
        return y.map(add);
    }
    if (y.length === 0) {
        return x.map(del);
    }
    if ((x.length + 1) * (y.length + 1) > MaxCells) {
        return [...x.map(del), ...y.map(add)];
    }
    const w = y.length + 1;
    const table = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) {
        for (let j = y.length - 1; j >= 0; j--) {
            table[i * w + j] =
                x[i] === y[j]
                    ? (table[(i + 1) * w + j + 1] as number) + 1
                    : Math.max(table[(i + 1) * w + j] as number, table[i * w + j + 1] as number);
        }
    }
    const out: Array<DiffLine> = [];
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
        if (x[i] === y[j]) {
            out.push({type: 'same', text: x[i] as string});
            i++;
            j++;
        } else if ((table[(i + 1) * w + j] as number) >= (table[i * w + j + 1] as number)) {
            out.push(del(x[i++] as string));
        } else {
            out.push(add(y[j++] as string));
        }
    }
    while (i < x.length) {
        out.push(del(x[i++] as string));
    }
    while (j < y.length) {
        out.push(add(y[j++] as string));
    }
    return out;
}
