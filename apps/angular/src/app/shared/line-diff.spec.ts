import {diffLines} from './line-diff';

describe('diffLines', () => {
    it('marks changed, added and removed lines between common ones', () => {
        expect(diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne')).toEqual([
            {type: 'same', text: 'a'},
            {type: 'del', text: 'b'},
            {type: 'add', text: 'B'},
            {type: 'same', text: 'c'},
            {type: 'same', text: 'd'},
            {type: 'add', text: 'e'},
        ]);
    });

    it('finds an insertion and a deletion in the middle with a longest common subsequence', () => {
        const diff = diffLines('1\n2\n3\n4\n5', '1\n3\n4\nx\n5');
        expect(diff.filter((l) => l.type === 'del').map((l) => l.text)).toEqual(['2']);
        expect(diff.filter((l) => l.type === 'add').map((l) => l.text)).toEqual(['x']);
        expect(diff.filter((l) => l.type === 'same').map((l) => l.text)).toEqual(['1', '3', '4', '5']);
    });

    it('returns only unchanged lines for equal texts', () => {
        expect(diffLines('x\ny', 'x\ny').every((l) => l.type === 'same')).toBe(true);
    });

    it('handles an empty side', () => {
        expect(diffLines('', 'a\nb')).toEqual([
            {type: 'del', text: ''},
            {type: 'add', text: 'a'},
            {type: 'add', text: 'b'},
        ]);
    });

    it('falls back to replace-all for huge inputs instead of building a giant table', () => {
        const a = Array.from({length: 3000}, (_, i) => `a${i}`).join('\n');
        const b = Array.from({length: 3000}, (_, i) => `b${i}`).join('\n');
        const diff = diffLines(a, b);
        expect(diff.filter((l) => l.type === 'del')).toHaveLength(3000);
        expect(diff.filter((l) => l.type === 'add')).toHaveLength(3000);
    });
});
