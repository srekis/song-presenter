import {isEditableTarget, keyDirection, neighbourId} from './song-navigation';
import {classifySwipe, type SwipeGesture} from './swipe';

describe('neighbourId', () => {
    const ids = ['a', 'b', 'c'];

    it('returns the next and previous song', () => {
        expect(neighbourId(ids, 'b', 1)).toBe('c');
        expect(neighbourId(ids, 'b', -1)).toBe('a');
    });

    it('selects the first song with ArrowRight when nothing is selected', () => {
        expect(neighbourId(ids, null, 1)).toBe('a');
    });

    it('does not wrap at the ends', () => {
        expect(neighbourId(ids, 'a', -1)).toBeNull();
        expect(neighbourId(ids, 'c', 1)).toBeNull();
    });

    it('handles an empty list and no selection going back', () => {
        expect(neighbourId([], 'a', 1)).toBeNull();
        expect(neighbourId([], null, 1)).toBeNull();
        expect(neighbourId(ids, null, -1)).toBeNull();
    });

    it('treats a selection outside the visible list like no selection', () => {
        expect(neighbourId(ids, 'zzz', 1)).toBe('a');
        expect(neighbourId(ids, 'zzz', -1)).toBeNull();
    });
});

describe('keyDirection', () => {
    const key = (k: string, extra: object = {}) => ({
        key: k,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        shiftKey: false,
        ...extra,
    });

    it('maps ArrowLeft/ArrowRight and ArrowUp/ArrowDown', () => {
        expect(keyDirection(key('ArrowLeft'))).toBe(-1);
        expect(keyDirection(key('ArrowRight'))).toBe(1);
        expect(keyDirection(key('ArrowUp'))).toBe(-1);
        expect(keyDirection(key('ArrowDown'))).toBe(1);
    });

    it('ignores other keys and modified arrows', () => {
        expect(keyDirection(key('PageDown'))).toBeNull();
        expect(keyDirection(key(' '))).toBeNull();
        for (const mod of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
            expect(keyDirection(key('ArrowRight', {[mod]: true}))).toBeNull();
            expect(keyDirection(key('ArrowDown', {[mod]: true}))).toBeNull();
        }
    });
});

describe('isEditableTarget', () => {
    it('recognises inputs, textareas, selects and contenteditable', () => {
        for (const html of ['<input>', '<textarea></textarea>', '<select></select>']) {
            const host = document.createElement('div');
            host.innerHTML = html;
            expect(isEditableTarget(host.firstElementChild)).toBe(true);
        }
        const editable = document.createElement('div');
        editable.setAttribute('contenteditable', 'true');
        const inner = document.createElement('span');
        editable.append(inner);
        expect(isEditableTarget(inner)).toBe(true);
    });

    it('is false for other elements and non-elements', () => {
        expect(isEditableTarget(document.createElement('button'))).toBe(false);
        expect(isEditableTarget(document)).toBe(false);
        expect(isEditableTarget(null)).toBe(false);
    });
});

describe('classifySwipe', () => {
    const swipe = (over: Partial<SwipeGesture> = {}): SwipeGesture => ({
        startX: 300,
        startY: 200,
        endX: 210,
        endY: 215,
        startTime: 1000,
        endTime: 1350,
        pointers: 1,
        ...over,
    });

    it('left swipe is next, right swipe is previous', () => {
        expect(classifySwipe(swipe())).toBe(1);
        expect(classifySwipe(swipe({endX: 391}))).toBe(-1);
    });

    it('accepts the exact thresholds', () => {
        expect(classifySwipe(swipe({endX: 240, endY: 200, endTime: 1800}))).toBe(1);
    });

    it('rejects too short swipes', () => {
        expect(classifySwipe(swipe({endX: 241, endY: 200}))).toBeNull();
    });

    it('rejects diagonal swipes', () => {
        expect(classifySwipe(swipe({endX: 210, endY: 300}))).toBeNull();
    });

    it('rejects too slow swipes', () => {
        expect(classifySwipe(swipe({endTime: 1801}))).toBeNull();
    });

    it('rejects multi-touch', () => {
        expect(classifySwipe(swipe({pointers: 2}))).toBeNull();
        expect(classifySwipe(swipe({pointers: 0}))).toBeNull();
    });
});
