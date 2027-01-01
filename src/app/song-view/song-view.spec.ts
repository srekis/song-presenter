import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {vi} from 'vitest';
import {DemoSongs} from '../demo-songs';
import {type FitEnvironment, FitEnvironmentToken} from '../fit-layout';
import {setLanguage} from '../i18n/i18n';
import {Library} from '../library';
import {MemoryStorage} from '../memory-storage';
import type {SongEntry} from '../models';
import {Screen} from '../screen';
import {DraftStore} from '../shared/drafts';
import {FakeSharedStore} from '../shared/fake-store';
import {SharedSession} from '../shared/shared-session';
import {SongStorage} from '../storage';
import {SongView} from './song-view';

const song = (id: string, source: string, subtitle?: string): SongEntry => ({
    id,
    title: `T${id}`,
    subtitle,
    source,
    demo: false,
});

async function mount(entry: SongEntry, env?: FitEnvironment) {
    TestBed.configureTestingModule({
        providers: [
            {provide: SongStorage, useValue: new MemoryStorage()},
            {provide: DemoSongs, useValue: []},
            ...(env ? [{provide: FitEnvironmentToken, useValue: env}] : []),
        ],
    });
    const fixture = TestBed.createComponent(SongView);
    fixture.componentRef.setInput('song', entry);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const chords = () => [...el.querySelectorAll('.chord')].map((c) => c.textContent).filter(Boolean);
    const click = async (label: string) => {
        (el.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement).click();
        await fixture.whenStable();
    };
    return {fixture, el, chords, click};
}

beforeEach(() => localStorage.clear());

describe('SongView', () => {
    it('transposes chords up and down and shows the offset', async () => {
        const {el, chords, click} = await mount(song('1', '[C]a [G7]b [Am]c'));
        await click('Transponovat nahoru');
        await click('Transponovat nahoru');
        expect(chords()).toEqual(['D', 'A7', 'Bm']);
        expect(el.querySelector('.semitones')?.textContent).toBe('+2');
        await click('Transponovat dolů');
        await click('Transponovat dolů');
        await click('Transponovat dolů');
        expect(chords()).toEqual(['B', 'Gb7', 'Abm']);
        expect(el.querySelector('.semitones')?.textContent).toBe('-1');
    });

    it('resets the transposition with Reset and when another song is shown', async () => {
        const {fixture, el, chords, click} = await mount(song('1', '[E]x'));
        await click('Transponovat nahoru');
        expect(chords()).toEqual(['F']);
        [...el.querySelectorAll('button')].find((b) => b.title === 'Reset transpozice')?.click();
        await fixture.whenStable();
        expect(chords()).toEqual(['E']);

        await click('Transponovat nahoru');
        fixture.componentRef.setInput('song', song('2', '[D]y'));
        await fixture.whenStable();
        expect(chords()).toEqual(['D']);
    });

    it('changes the font size within limits', async () => {
        localStorage.setItem('song-presenter.fitToPage', 'false');
        const {el, click} = await mount(song('1', '[C]x'));
        const size = () => (el.querySelector('.lyrics') as HTMLElement).style.fontSize;
        expect(size()).toBe('22px');
        await click('Zvětšit písmo');
        expect(size()).toBe('24px');
        for (let i = 0; i < 40; i++) {
            await click('Zmenšit písmo');
        }
        expect(size()).toBe('12px');
    });

    it('shows the subtitle under the title when the song has one', async () => {
        const {el} = await mount(song('1', '[C]x', 'Kapela Šest'));
        expect(el.querySelector('h2')?.textContent).toBe('T1');
        expect(el.querySelector('.subtitle')?.textContent).toBe('Kapela Šest');
    });

    it('shows no subtitle element for a song without one', async () => {
        const {el} = await mount(song('1', '[C]x'));
        expect(el.querySelector('.subtitle')).toBeNull();
    });

    it('exports the song as a one-page PDF file', async () => {
        const {el, fixture} = await mount(song('1', '[C]x'));
        const save = vi.fn();
        const addImage = vi.fn();
        const ctor = vi.fn().mockImplementation(function (this: unknown) {
            return {addImage, save};
        });
        const toDataURL = vi.fn(() => 'data:image/jpeg;base64,xxx');
        const html2canvas = vi.fn(async () => ({toDataURL}) as unknown as HTMLCanvasElement);

        (fixture.componentInstance as unknown as {pdfLibs: () => Promise<unknown>}).pdfLibs = async () => ({
            jsPDF: ctor,
            html2canvas,
        });

        const button = [...el.querySelectorAll('button')].find((b) => b.title === 'Exportovat PDF') as HTMLButtonElement;
        button.click();
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r, 0));

        expect(html2canvas).toHaveBeenCalledOnce();
        expect(ctor).toHaveBeenCalledOnce();
        expect(addImage).toHaveBeenCalledOnce();
        expect(save).toHaveBeenCalledWith('t1.pdf');
    });
});

describe('SongView help dialog', () => {
    let blobs: Array<Blob>;
    let createObjectURL: typeof URL.createObjectURL;

    beforeEach(() => {
        blobs = [];
        createObjectURL = URL.createObjectURL;
        URL.createObjectURL = (blob: Blob) => {
            blobs.push(blob);
            return `blob:help-doc-${blobs.length}`;
        };
    });

    afterEach(() => {
        URL.createObjectURL = createObjectURL;
    });

    /** Wait until the lazy documentation chunk has loaded and the iframe has rendered its blob URL. */
    const waitForDoc = async (fixture: ComponentFixture<SongView>, el: HTMLElement, blobCount: number) => {
        await vi.waitFor(
            async () => {
                await fixture.whenStable();
                fixture.detectChanges();
                expect(blobs.length).toBeGreaterThanOrEqual(blobCount);
                expect(el.querySelector('[role="dialog"] iframe')?.getAttribute('src')).toBe(`blob:help-doc-${blobCount}`);
            },
            {timeout: 5000, interval: 20},
        );
    };

    it('opens the full documentation from the toolbar and closes with the button, backdrop or Escape', async () => {
        const {el, fixture, click} = await mount(song('1', '[C]x'));
        expect(el.querySelector('[aria-label="Nápověda"]')).toBeTruthy();
        const dialog = () => el.querySelector('[role="dialog"]');
        expect(dialog()).toBeNull();

        await click('Nápověda');
        await waitForDoc(fixture, el, 1);
        expect(dialog()?.getAttribute('aria-label')).toBe('Nápověda k aplikaci');
        expect(await blobs[0]?.text()).toContain('<html lang="cs">');

        (dialog()?.querySelector('.close') as HTMLButtonElement | null)?.click();
        await fixture.whenStable();
        expect(dialog()).toBeNull();

        await click('Nápověda');
        el.querySelector('.modal-backdrop')?.dispatchEvent(new MouseEvent('click', {bubbles: true}));
        await fixture.whenStable();
        expect(dialog()).toBeNull();

        await click('Nápověda');
        document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        await fixture.whenStable();
        expect(dialog()).toBeNull();
    });

    it('shows the English documentation when the UI language is English', async () => {
        const {el, fixture, click} = await mount(song('1', '[C]x'));
        try {
            setLanguage('en');
            await fixture.whenStable();
            await click('Help');
            await waitForDoc(fixture, el, 1);
            expect(el.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('App help');
            expect(await blobs[0]?.text()).toContain('<html lang="en">');
        } finally {
            setLanguage('cs');
        }
    });

    it('follows the language switch inside the documentation and closes on its message', async () => {
        const {el, fixture, click} = await mount(song('1', '[C]x'));
        try {
            await click('Nápověda');
            await waitForDoc(fixture, el, 1);
            window.dispatchEvent(new MessageEvent('message', {data: 'help-language:en', origin: location.origin}));
            await waitForDoc(fixture, el, 2);
            expect(el.querySelector('[aria-label="Help"]')).toBeTruthy();
            expect(await blobs[1]?.text()).toContain('<html lang="en">');

            window.dispatchEvent(new MessageEvent('message', {data: 'close-help', origin: location.origin}));
            await fixture.whenStable();
            expect(el.querySelector('[role="dialog"]')).toBeNull();
        } finally {
            setLanguage('cs');
        }
    });

    it('shows one Follow button per active leader even when a legacy main document duplicates a leader', async () => {
        const {fixture, el} = await mount(song('1', '[C]x'));
        const store = new FakeSharedStore();
        const write = (id: string, leaderUid: string, leaderName: string, updatedAt: number) =>
            store.commit([
                {
                    type: 'set',
                    path: `libraries/L1/sessions/${id}`,
                    data: {
                        leaderUid,
                        leaderName,
                        songId: null,
                        playlistId: null,
                        transpose: 0,
                        updatedAt: {$timestamp: updatedAt},
                        active: true,
                    },
                },
            ]);
        await write('main', 'other', 'Ona', 900);
        await write('other', 'other', 'Ona', 1000);
        await write('third', 'third', 'Karel', 1100);
        const session = new SharedSession({
            store,
            libraryId: 'L1',
            initialName: 'Kapela',
            uid: 'me',
            displayName: 'Já',
            drafts: new DraftStore(localStorage),
            newId: () => 'id',
            location: () => ({origin: 'https://x.test', base: '/'}),
        });
        session.start();
        session.following.set(false);
        TestBed.inject(Library).useSession(session);
        await fixture.whenStable();
        try {
            setLanguage('en');
            await fixture.whenStable();
            const followButtons = () =>
                [...el.querySelectorAll('button')]
                    .map((b) => b.textContent?.trim() ?? '')
                    .filter((text) => text.startsWith('Follow:') || text.startsWith('Following:'));
            expect(followButtons()).toEqual(['Follow: Ona', 'Follow: Karel']);

            // A legacy document arriving later is ignored by the client as well.
            await write('main2', 'third', 'Karel', 1200);
            await fixture.whenStable();
            expect(followButtons()).toEqual(['Follow: Ona', 'Follow: Karel']);
        } finally {
            setLanguage('cs');
            session.stop();
        }
    });
});

/** Fake layout: the song fits when its text length times font size per column stays within a budget. */
function fakeLayout(budget: number, width = 300) {
    const state = {budget, width, calls: 0};
    const env: FitEnvironment = {
        availableWidth: () => state.width,
        fits: (content) => {
            state.calls++;
            const size = Number.parseFloat(content.style.fontSize);
            const columns = Number(content.style.columnCount);
            return ((content.textContent?.length ?? 0) * size) / columns <= state.budget;
        },
    };
    return {state, env};
}

describe('SongView fit to page', () => {
    const lyrics = (el: HTMLElement) => el.querySelector('.lyrics') as HTMLElement;
    const textLength = (el: HTMLElement) => lyrics(el).textContent?.length ?? 0;
    const shownSize = (el: HTMLElement) => el.querySelector('.fit-size')?.textContent;
    const longSong = '[C]Aleluja chválíme tě [F]Pane náš [C]králi králů věčný [G]amen';

    it('picks the largest font size that fits and shows it read-only', async () => {
        const {env} = fakeLayout(0);
        const {el, fixture} = await mount(song('1', longSong), env);
        const len = textLength(el);
        const layout = fakeLayout(len * 37.9);
        TestBed.resetTestingModule();
        const again = await mount(song('1', longSong), layout.env);
        expect(shownSize(again.el)).toBe('37 px');
        expect(lyrics(again.el).style.fontSize).toBe('37px');
        expect(lyrics(again.el).style.columnCount).toBe('1');
        expect(fixture).toBeTruthy();
    });

    it('caps the font size at 40 px when everything fits easily', async () => {
        const {env} = fakeLayout(1e9);
        const {el} = await mount(song('1', '[C]x'), env);
        expect(shownSize(el)).toBe('40 px');
    });

    it('uses more columns when the width allows and the font grows enough', async () => {
        const probe = await mount(song('1', longSong), fakeLayout(0).env);
        const len = textLength(probe.el);
        TestBed.resetTestingModule();
        const {state, env} = fakeLayout(len * 12.5, 800); // 800 px -> up to 3 columns of >= 260 px
        const {el} = await mount(song('1', longSong), env);
        expect(lyrics(el).style.columnCount).toBe('3');
        expect(shownSize(el)).toBe('37 px');
        expect(state.calls).toBeGreaterThan(0);
    });

    it('stays at one column when the area is too narrow for two', async () => {
        const probe = await mount(song('1', longSong), fakeLayout(0).env);
        const len = textLength(probe.el);
        TestBed.resetTestingModule();
        const {el} = await mount(song('1', longSong), fakeLayout(len * 12.5, 519).env);
        expect(lyrics(el).style.columnCount).toBe('1');
        expect(shownSize(el)).toBe('12 px');
    });

    it('disables the manual font buttons while fitting and enables them when switched off', async () => {
        const {el, fixture, click} = await mount(song('1', '[C]x'), fakeLayout(1e9).env);
        const button = (label: string) => el.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
        expect(button('Zvětšit písmo').disabled).toBe(true);
        expect(button('Zmenšit písmo').disabled).toBe(true);

        (el.querySelector('.fit-toggle input') as HTMLInputElement).click();
        await fixture.whenStable();
        expect(button('Zvětšit písmo').disabled).toBe(false);
        expect(el.querySelector('.fit-size')).toBeNull();
        await click('Zvětšit písmo');
        expect(lyrics(el).style.fontSize).toBe('24px');
        expect(lyrics(el).style.columnCount).toBe('1');
    });

    it('persists the toggle and restores it in a new session', async () => {
        const first = await mount(song('1', '[C]x'), fakeLayout(1e9).env);
        (first.el.querySelector('.fit-toggle input') as HTMLInputElement).click();
        await first.fixture.whenStable();
        expect(localStorage.getItem('song-presenter.fitToPage')).toBe('false');

        TestBed.resetTestingModule();
        const second = await mount(song('1', '[C]x'), fakeLayout(1e9).env);
        expect((second.el.querySelector('.fit-toggle input') as HTMLInputElement).checked).toBe(false);
        expect(lyrics(second.el).style.fontSize).toBe('22px');
    });

    it('does not measure anything while switched off', async () => {
        localStorage.setItem('song-presenter.fitToPage', 'false');
        const {state, env} = fakeLayout(1e9);
        await mount(song('1', '[C]x'), env);
        expect(state.calls).toBe(0);
    });

    it('refits when another song is shown', async () => {
        const probe = await mount(song('1', longSong), fakeLayout(0).env);
        const len = textLength(probe.el);
        TestBed.resetTestingModule();
        const {env} = fakeLayout(len * 30.5);
        const {fixture, el} = await mount(song('1', longSong), env);
        expect(shownSize(el)).toBe('30 px');
        fixture.componentRef.setInput('song', song('2', `${longSong} a ještě jeden dlouhý řádek písně`));
        await fixture.whenStable();
        expect(Number.parseInt(shownSize(el) ?? '', 10)).toBeLessThan(30);
    });

    it('refits when transposition widens the chords', async () => {
        const probe = await mount(song('1', longSong), fakeLayout(0).env);
        const len = textLength(probe.el);
        TestBed.resetTestingModule();
        const {env} = fakeLayout(len * 29.9);
        const {el, click} = await mount(song('1', longSong), env);
        expect(shownSize(el)).toBe('29 px');
        await click('Transponovat nahoru'); // C -> C#, F -> F#, G -> G#: four characters more
        expect(textLength(el)).toBe(len + 4);
        expect(Number.parseInt(shownSize(el) ?? '', 10)).toBeLessThan(29);
    });

    it('refits when fullscreen toggles', async () => {
        const {state, env} = fakeLayout(1e9);
        const {fixture, el} = await mount(song('1', '[C]x'), env);
        expect(shownSize(el)).toBe('40 px');
        state.budget = textLength(el) * 31.5; // the fullscreen area is different
        TestBed.inject(Screen).fullscreen.set(true);
        await fixture.whenStable();
        expect(shownSize(el)).toBe('31 px');
    });

    it('refits when the observed area is resized', async () => {
        const callbacks: Array<() => void> = [];
        vi.stubGlobal(
            'ResizeObserver',
            class {
                public constructor(callback: () => void) {
                    callbacks.push(callback);
                }
                public observe(): void {
                    // Nothing to observe: the test triggers callbacks itself.
                }
                public disconnect(): void {
                    // Nothing to disconnect.
                }
            },
        );
        const frames: Array<() => void> = [];
        vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
        try {
            const {state, env} = fakeLayout(1e9);
            const {fixture, el} = await mount(song('1', '[C]x'), env);
            expect(callbacks).toHaveLength(1);
            state.budget = textLength(el) * 23.5;
            callbacks[0]?.();
            callbacks[0]?.();
            frames.forEach((frame) => {
                frame();
            });
            await fixture.whenStable();
            expect(shownSize(el)).toBe('23 px');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('falls back to the smallest font with scrolling when nothing fits', async () => {
        const {el, fixture} = await mount(song('1', longSong), fakeLayout(0).env);
        const stage = el.querySelector('.stage') as HTMLElement;
        expect(shownSize(el)).toBe('10 px');
        expect(lyrics(el).style.columnCount).toBe('1');
        expect(stage.classList.contains('scrollable')).toBe(true);
        expect(fixture).toBeTruthy();
    });

    it('does not allow scrolling when the song fits', async () => {
        const {el} = await mount(song('1', '[C]x'), fakeLayout(1e9).env);
        expect((el.querySelector('.stage') as HTMLElement).classList.contains('scrollable')).toBe(false);
    });
});

describe('SongView uppercase', () => {
    const lyrics = (el: HTMLElement) => el.querySelector('.lyrics') as HTMLElement;
    const toggle = (el: HTMLElement) => el.querySelector('.uppercase-toggle input') as HTMLInputElement;
    const shownSize = (el: HTMLElement) => el.querySelector('.fit-size')?.textContent;
    const source = '[Em]Pisen [D/F#]pro [C]nás\n{c:V1}\nDalsi radek';

    it('capitalizes the lyrics but not the chords, headings or title', async () => {
        const {el, fixture} = await mount(song('1', source, 'Kapela Šest'), fakeLayout(1e9).env);
        toggle(el).click();
        await fixture.whenStable();
        expect(lyrics(el).classList.contains('uppercase')).toBe(true);
        const text = el.querySelector('.text') as HTMLElement;
        expect(getComputedStyle(text).textTransform).toBe('uppercase');
        const chord = el.querySelector('.chord') as HTMLElement;
        expect(getComputedStyle(chord).textTransform).not.toBe('uppercase');
        expect([...el.querySelectorAll('.chord')].map((c) => c.textContent).filter(Boolean)).toEqual(['Em', 'D/F#', 'C']);
        expect(text.textContent).toBe('Pisen '); // the content itself is never altered
        expect(el.querySelector('h2')?.textContent).toBe('T1');
        expect(el.querySelector('.subtitle')?.textContent).toBe('Kapela Šest');
    });

    it('is off by default', async () => {
        const {el} = await mount(song('1', source), fakeLayout(1e9).env);
        expect(toggle(el).checked).toBe(false);
        expect(lyrics(el).classList.contains('uppercase')).toBe(false);
    });

    it('persists the choice and restores it in a new session', async () => {
        const first = await mount(song('1', source), fakeLayout(1e9).env);
        toggle(first.el).click();
        await first.fixture.whenStable();
        expect(localStorage.getItem('song-presenter.uppercase')).toBe('true');

        TestBed.resetTestingModule();
        const second = await mount(song('1', source), fakeLayout(1e9).env);
        expect(toggle(second.el).checked).toBe(true);
        expect(lyrics(second.el).classList.contains('uppercase')).toBe(true);

        toggle(second.el).click();
        await second.fixture.whenStable();
        expect(localStorage.getItem('song-presenter.uppercase')).toBe('false');
        expect(lyrics(second.el).classList.contains('uppercase')).toBe(false);
    });

    it('refits the page when toggled while fitting', async () => {
        const {state, env} = fakeLayout(1e9);
        const {el, fixture} = await mount(song('1', source), env);
        const before = state.calls;
        expect(shownSize(el)).toBe('40 px');
        toggle(el).click();
        await fixture.whenStable();
        expect(state.calls).toBeGreaterThan(before);
        const afterOn = state.calls;
        toggle(el).click();
        await fixture.whenStable();
        expect(state.calls).toBeGreaterThan(afterOn);
    });

    it('works with fitting switched off and measures nothing', async () => {
        localStorage.setItem('song-presenter.fitToPage', 'false');
        const {state, env} = fakeLayout(1e9);
        const {el, fixture} = await mount(song('1', source), env);
        toggle(el).click();
        await fixture.whenStable();
        expect(lyrics(el).classList.contains('uppercase')).toBe(true);
        expect(state.calls).toBe(0);
    });
});

function fakePointer(type: string, props: Record<string, unknown>): Event {
    const event = new Event(type, {bubbles: true});
    for (const [k, v] of Object.entries(props)) {
        Object.defineProperty(event, k, {value: v});
    }
    return event;
}

describe('SongView navigation', () => {
    async function mountList(selected: string | null = 'b') {
        const songs = [song('a', '[C]a'), song('b', '[D]b'), song('c', '[E]c')];
        TestBed.configureTestingModule({
            providers: [
                {provide: SongStorage, useValue: new MemoryStorage()},
                {provide: DemoSongs, useValue: songs},
            ],
        });
        const library = TestBed.inject(Library);
        await library.load();
        library.select(selected);
        const fixture = TestBed.createComponent(SongView);
        fixture.componentRef.setInput('song', songs[1]);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        const stage = el.querySelector('.stage') as HTMLElement;
        const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
            const e = new KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true, ...init});
            target.dispatchEvent(e);
            return e;
        };
        // biome-ignore lint/complexity/useMaxParams: positional helper that mirrors a pointer event
        const ptr = (type: string, id: number, x: number, y: number, t: number, target: Element = stage) =>
            target.dispatchEvent(
                fakePointer(type, {
                    pointerId: id,
                    pointerType: 'touch',
                    clientX: x,
                    clientY: y,
                    timeStamp: t,
                }),
            );
        return {fixture, library, key, ptr, stage};
    }

    it('moves with ArrowRight and ArrowLeft and prevents default only when it moved', async () => {
        const {library, key} = await mountList('b');
        expect(key('ArrowRight').defaultPrevented).toBe(true);
        expect(library.selectedId()).toBe('c');
        expect(key('ArrowRight').defaultPrevented).toBe(false);
        expect(library.selectedId()).toBe('c');
        key('ArrowLeft');
        key('ArrowLeft');
        expect(library.selectedId()).toBe('a');
        expect(key('PageDown').defaultPrevented).toBe(false);
    });

    it('does not switch songs with arrow keys while the help dialog is open', async () => {
        const {fixture, library, key} = await mountList('b');
        const el = fixture.nativeElement as HTMLElement;
        (el.querySelector('[aria-label="Nápověda"]') as HTMLButtonElement).click();
        await fixture.whenStable();
        expect(key('ArrowRight').defaultPrevented).toBe(false);
        expect(library.selectedId()).toBe('b');
    });

    it('moves with ArrowDown and ArrowUp as well', async () => {
        const {library, key} = await mountList('a');
        expect(key('ArrowDown').defaultPrevented).toBe(true);
        expect(library.selectedId()).toBe('b');
        key('ArrowDown');
        expect(library.selectedId()).toBe('c');
        expect(key('ArrowDown').defaultPrevented).toBe(false);
        key('ArrowUp');
        expect(library.selectedId()).toBe('b');
    });

    it('follows the filtered list', async () => {
        const {library, key} = await mountList('a');
        library.query.set('Tc');
        key('ArrowRight');
        expect(library.selectedId()).toBe('c');
    });

    it('ignores arrows in inputs, textareas and with modifiers', async () => {
        const {library, key} = await mountList('b');
        for (const tag of ['input', 'textarea']) {
            const field = document.body.appendChild(document.createElement(tag));
            key('ArrowRight', {}, field);
            field.remove();
        }
        key('ArrowRight', {ctrlKey: true});
        key('ArrowRight', {shiftKey: true});
        expect(library.selectedId()).toBe('b');
    });

    it('does nothing in the editor, where no song view exists', async () => {
        const {fixture, library, key} = await mountList('b');
        fixture.destroy(); // the editor replaces the song view
        key('ArrowRight');
        expect(library.selectedId()).toBe('b');
    });

    it('swipes left to the next and right to the previous song', async () => {
        const {library, ptr} = await mountList('b');
        ptr('pointerdown', 1, 300, 200, 0);
        ptr('pointerup', 1, 200, 210, 300);
        expect(library.selectedId()).toBe('c');
        ptr('pointerdown', 1, 100, 200, 1000);
        ptr('pointerup', 1, 220, 190, 1300);
        expect(library.selectedId()).toBe('b');
    });

    it('ignores slow, diagonal, multi-touch, mouse and button-started swipes', async () => {
        const {library, ptr, stage} = await mountList('b');
        ptr('pointerdown', 1, 300, 200, 0);
        ptr('pointerup', 1, 200, 200, 900);
        ptr('pointerdown', 1, 300, 200, 0);
        ptr('pointerup', 1, 200, 400, 200);
        ptr('pointerdown', 1, 300, 200, 0);
        ptr('pointerdown', 2, 320, 200, 10);
        ptr('pointerup', 2, 320, 200, 100);
        ptr('pointerup', 1, 200, 200, 200);
        const button = stage.appendChild(document.createElement('button'));
        ptr('pointerdown', 1, 300, 200, 0, button);
        ptr('pointerup', 1, 200, 200, 200, button);
        stage.dispatchEvent(
            fakePointer('pointerdown', {
                pointerId: 9,
                pointerType: 'mouse',
                clientX: 300,
                clientY: 200,
                timeStamp: 0,
            }),
        );
        expect(library.selectedId()).toBe('b');
    });
});
