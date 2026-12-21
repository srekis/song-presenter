import {type FitEnvironment, observeResize, runFit} from './fit-layout';

describe('runFit', () => {
    const setup = (width: number, limit: number) => {
        const stage = document.createElement('div');
        const content = document.createElement('div');
        stage.append(content);
        const env: FitEnvironment = {
            availableWidth: () => width,
            fits: (el) => Number.parseFloat(el.style.fontSize) / Number(el.style.columnCount) <= limit,
        };
        return {stage, content, env};
    };

    it('leaves the winning size and columns on the content element', () => {
        const {stage, content, env} = setup(700, 16.5);
        stage.style.overflow = 'auto';
        expect(runFit(stage, content, env)).toEqual({fontSize: 33, columns: 2, fits: true});
        expect(content.style.fontSize).toBe('33px');
        expect(content.style.columnCount).toBe('2');
        expect(stage.style.overflow).toBe('auto');
    });

    it('limits columns so each stays at least 260 px wide', () => {
        const {stage, content, env} = setup(779, 17.5);
        expect(runFit(stage, content, env).columns).toBe(2);
    });

    it('reports fits=false at the minimum size when nothing fits', () => {
        const {stage, content, env} = setup(400, 3);
        expect(runFit(stage, content, env)).toEqual({fontSize: 10, columns: 1, fits: false});
        expect(content.style.fontSize).toBe('10px');
    });
});

describe('observeResize', () => {
    it('coalesces notifications per frame and stops observing', () => {
        const notify: Array<() => void> = [];
        const disconnect = vi.fn();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                public constructor(callback: () => void) {
                    notify.push(callback);
                }
                public observe(): void {
                    // Nothing to observe: the test triggers callbacks itself.
                }
                public disconnect = disconnect;
            },
        );
        const frames = new Map<number, () => void>();
        vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.set(frames.size + 1, cb).size);
        vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
        try {
            const callback = vi.fn();
            const stop = observeResize(document.createElement('div'), callback);
            notify[0]?.();
            notify[0]?.();
            expect(frames.size).toBe(1);
            frames.get(1)?.();
            expect(callback).toHaveBeenCalledTimes(1);
            stop();
            expect(disconnect).toHaveBeenCalledOnce();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
