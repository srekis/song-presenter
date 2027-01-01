import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import {type FitResult, fitToPage, parseSpt, serializeSpt, transposeSong} from '@song-presenter/core';
import {
    FitEnvironmentToken,
    FitPreference,
    MaxColumns,
    MaxFontSize,
    MinColumnWidth,
    MinFontSize,
    observeResize,
    runFit,
} from '../fit-layout';
import {HelpDialog} from '../help-dialog/help-dialog';
import {HistoryDialog} from '../history-dialog/history-dialog';
import type {MessageKey} from '../i18n/cs';
import {t} from '../i18n/i18n';
import {Icon} from '../icon/icon';
import {LanguageSwitcher} from '../language-switcher/language-switcher';
import {Library} from '../library';
import type {SongEntry} from '../models';
import {Screen} from '../screen';
import {syncLabelOf} from '../shared/conflict';
import type {PdfLibs} from '../song-export';
import {SongLines} from '../song-lines/song-lines';
import {isEditableTarget, keyDirection, neighbourId} from '../song-navigation';
import {exportFileName} from '../song-utils';
import {classifySwipe} from '../swipe';
import {ThemePreference} from '../theme-preference';
import {UppercasePreference} from '../uppercase-preference';

const MinFont = 12;
const MaxFont = 40;
/** Printable area (A4 minus 10mm margins on each side) used for print-only fitting. */
const PrintWidthMm = 190;
/** A4 height minus margins and room for the song heading. */
const PrintHeightMm = 255;
const MmToPx = 96 / 25.4;

/** Presentation mode: transposable, zoomable lyrics with chords plus the song's toolbar. */
@Component({
    selector: 'app-song-view',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SongLines, HistoryDialog, HelpDialog, Icon, LanguageSwitcher],
    templateUrl: './song-view.html',
    styleUrl: './song-view.css',
    host: {'(document:keydown)': 'onKeydown($event)'},
})
export class SongView {
    protected readonly t = t;
    protected readonly library = inject(Library);
    protected readonly screen = inject(Screen);

    public readonly song = input.required<SongEntry>();
    public readonly edit = output<void>();
    public readonly exportSong = output<void>();

    protected readonly fitPreference = inject(FitPreference);
    protected readonly themePreference = inject(ThemePreference);
    protected readonly uppercasePreference = inject(UppercasePreference);
    protected readonly uppercase = this.uppercasePreference.enabled;
    private readonly destroyRef = inject(DestroyRef);
    private readonly fitEnvironment = inject(FitEnvironmentToken);
    private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
    private readonly content = viewChild.required<unknown, ElementRef<HTMLElement>>('lyrics', {
        read: ElementRef,
    });

    protected readonly fontSize = signal(22);
    /** Last computed fit; committed after the real element was already styled with it. */
    protected readonly fit = signal<FitResult>(
        {fontSize: 22, columns: 1, fits: true},
        {equal: (a, b) => a.fontSize === b.fontSize && a.columns === b.columns && a.fits === b.fits},
    );
    /** Bumped by the resize observer to trigger a refit. */
    private readonly resized = signal(0);

    protected readonly fitting = this.fitPreference.enabled;
    protected readonly effectiveFontSize = computed(() => (this.fitting() ? this.fit().fontSize : this.fontSize()));
    protected readonly effectiveColumns = computed(() => (this.fitting() ? this.fit().columns : 1));
    /** Without a fit (switch off, or even the smallest font is too big) the song scrolls. */
    protected readonly scrollable = computed(() => !(this.fitting() && this.fit().fits));

    /** Transposition resets whenever another song is shown. */
    protected readonly semitones = linkedSignal<{id: string; t: number}, number>({
        source: () => ({id: this.song().id, t: this.followedTranspose()}),
        computation: (s) => s.t,
    });

    /** Transpose requested by the followed leader for the current song. */
    private readonly followedTranspose = computed(() => {
        const session = this.library.session();
        const live = session?.activeLeader();
        if (!(session && live && session.following()) || session.isLeader()) {
            return 0;
        }
        return live.songId === this.song().id ? live.transpose : 0;
    });

    public constructor() {
        afterNextRender(() => {
            const stop = observeResize(this.stage().nativeElement, () => this.resized.update((n) => n + 1));
            this.destroyRef.onDestroy(stop);
        });
        // Runs after each render that followed a change of any signal read here, before the browser paints.
        afterRenderEffect(() => {
            if (!this.fitting()) {
                return;
            }
            this.rendered(); // song or transposition changed: text and chords differ
            this.uppercase(); // capitals are wider
            this.screen.fullscreen();
            this.resized();
            this.fit.set(runFit(this.stage().nativeElement, this.content().nativeElement, this.fitEnvironment));
        });

        afterRenderEffect(() => {
            this.song();
            this.animateEntrance();
        });

        // When leading a live session, publish the current song + transpose.
        afterRenderEffect(() => {
            const session = this.library.session();
            if (!session?.leading()) {
                return;
            }
            session.publishLive(this.song().id, this.library.activePlaylistId(), this.semitones());
        });
    }

    protected readonly rendered = computed(() => transposeSong(parseSpt(this.song().source, this.song().title), this.semitones()));

    protected readonly transposeLabel = computed(() => {
        const n = this.semitones();
        return n > 0 ? `+${n}` : `${n}`;
    });

    protected readonly historyOpen = signal(false);
    protected readonly helpOpen = signal(false);
    /** Whether the toolbar drawer is open (narrow screens only). */
    protected readonly toolsOpen = signal(false);
    protected readonly syncLabel = computed(() => {
        const session = this.library.session();
        return session ? syncLabelOf(session.songSync(this.song().id)) : '';
    });

    protected restoreRevision(source: string): void {
        this.historyOpen.set(false);
        this.library.saveSong(this.song().id, source);
    }

    /** Writes the currently transposed chords into the song source and resets transposition. */
    protected applyTranspose(): void {
        const n = this.semitones();
        if (n === 0) {
            return;
        }
        const source = serializeSpt(transposeSong(parseSpt(this.song().source, this.song().title), n));
        this.library.saveSong(this.song().id, source);
        this.semitones.set(0);
    }

    /** All playlists; those that already contain the song are flagged so they show as ticked and disabled. */
    protected readonly playlistChoices = computed(() =>
        this.library.playlists().map((p) => ({id: p.id, name: p.name, contains: p.songIds.includes(this.song().id)})),
    );

    /** Side the next shown song slides in from (set by arrows/swipe, cleared once animated). */
    private enterFrom: -1 | 0 | 1 = 0;
    private shownId: string | null = null;

    /** Slides (arrows, swipe) or fades (list click) the song in after another one was selected. */
    private animateEntrance(): void {
        const id = this.song().id;
        const previous = this.shownId;
        this.shownId = id;
        const side = this.enterFrom;
        this.enterFrom = 0;
        const element = this.content().nativeElement;
        if (previous === null || previous === id || typeof element.animate !== 'function') {
            return;
        }
        if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            return;
        }
        element.animate(
            [
                {opacity: 0, transform: `translateX(${side * 48}px)`},
                {opacity: 1, transform: 'translateX(0)'},
            ],
            {duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)'},
        );
    }

    /** Active touch/pen pointers of the current gesture, and its start. */
    private readonly touches = new Set<number>();
    private gesture: {x: number; y: number; time: number; pointers: number} | null = null;

    /** Shows the neighbouring song of the visible sidebar list; returns whether it changed. */
    private navigate(direction: -1 | 1): boolean {
        const ids = this.library.visible().map((s) => s.id);
        const next = neighbourId(ids, this.library.selectedId(), direction);
        if (next === null) {
            return false;
        }
        this.enterFrom = direction;
        this.library.select(next);
        return true;
    }

    protected onKeydown(event: KeyboardEvent): void {
        const direction = keyDirection(event);
        if (direction === null || isEditableTarget(event.target) || this.helpOpen()) {
            return;
        }
        if (this.navigate(direction)) {
            event.preventDefault();
        }
    }

    protected onPointerDown(event: PointerEvent): void {
        if (event.pointerType === 'mouse') {
            return;
        }
        this.touches.add(event.pointerId);
        if (this.gesture) {
            this.gesture.pointers = Math.max(this.gesture.pointers, this.touches.size);
        } else if (!(event.target instanceof Element && event.target.closest('button, input, a, select, textarea'))) {
            this.gesture = {x: event.clientX, y: event.clientY, time: event.timeStamp, pointers: 1};
        }
    }

    protected onPointerUp(event: PointerEvent): void {
        if (!this.touches.delete(event.pointerId)) {
            return;
        }
        const start = this.gesture;
        if (this.touches.size > 0 || !start) {
            if (this.touches.size === 0) {
                this.gesture = null;
            }
            return;
        }
        this.gesture = null;
        const direction = classifySwipe({
            startX: start.x,
            startY: start.y,
            endX: event.clientX,
            endY: event.clientY,
            startTime: start.time,
            endTime: event.timeStamp,
            pointers: start.pointers,
        });
        if (direction !== null) {
            this.navigate(direction);
        }
    }

    protected onPointerCancel(event: PointerEvent): void {
        this.touches.delete(event.pointerId);
        if (this.touches.size === 0) {
            this.gesture = null;
        }
    }

    protected zoom(delta: number): void {
        this.fontSize.update((size) => Math.min(MaxFont, Math.max(MinFont, size + delta)));
    }

    protected transpose(delta: number): void {
        this.semitones.update((n) => n + delta);
    }

    protected addToPlaylist(event: Event): void {
        const select = event.target as HTMLSelectElement;
        if (select.value) {
            this.library.addToPlaylist(select.value, this.song().id);
        }
        select.value = '';
    }

    /** Overridable in tests to avoid loading real PDF libs. */
    protected pdfLibs(): Promise<PdfLibs> {
        return Promise.all([import('jspdf').then((m) => m.jsPDF), import('html2canvas').then((m) => m.default)]).then(
            ([jsPDF, html2canvas]) => ({jsPDF, html2canvas}),
        );
    }

    protected async exportPdf(): Promise<void> {
        const {jsPDF, html2canvas} = await this.pdfLibs();
        if (!html2canvas) {
            throw new Error('html2canvas unavailable');
        }
        const {page, cleanup} = this.buildPrintPage();
        try {
            const widthPx = Math.round(PrintWidthMm * MmToPx);
            const heightPx = Math.round(PrintHeightMm * MmToPx);
            const canvas = await html2canvas(page, {
                scale: 2,
                backgroundColor: '#ffffff',
                width: widthPx,
                height: heightPx,
                windowWidth: widthPx,
                windowHeight: heightPx,
            });
            const img = canvas.toDataURL('image/jpeg', 0.95);
            const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
            doc.addImage(img, 'JPEG', 10, 10, PrintWidthMm, PrintHeightMm, undefined, 'FAST');
            doc.save(exportFileName(this.song().title).replace(/\.spt$/i, '.pdf'));
        } finally {
            cleanup();
        }
    }

    /**
     * Builds an offscreen A4 page (heading + lyrics) fitted to exactly one page.
     * Caller must call cleanup() to remove it from the DOM.
     */
    private buildPrintPage(): {page: HTMLElement; cleanup: () => void} {
        const widthPx = Math.round(PrintWidthMm * MmToPx);
        const heightPx = Math.round(PrintHeightMm * MmToPx);
        const page = document.createElement('div');
        page.style.position = 'fixed';
        page.style.left = '-10000px';
        page.style.top = '0';
        page.style.width = `${widthPx}px`;
        page.style.height = `${heightPx}px`;
        page.style.padding = '0';
        page.style.margin = '0';
        page.style.overflow = 'hidden';
        page.style.background = '#ffffff';
        page.style.color = '#1b1d27';
        page.style.fontFamily = 'system-ui, sans-serif';
        page.style.setProperty('--chord-color', '#b4231a');
        page.style.setProperty('--muted', '#6a6f85');
        page.style.setProperty('--accent', '#1e3a8a');

        const heading = document.createElement('div');
        heading.style.borderBottom = '1px solid #000';
        heading.style.padding = '0 0 10px';
        heading.style.margin = '0 0 10px';
        const title = document.createElement('h2');
        title.textContent = this.song().title;
        title.style.margin = '0';
        title.style.fontSize = '18px';
        title.style.lineHeight = '1.2';
        title.style.color = '#1e3a8a';
        heading.appendChild(title);
        const subtitle = this.song().subtitle;
        if (subtitle) {
            const sub = document.createElement('p');
            sub.textContent = subtitle;
            sub.style.margin = '2px 0 0';
            sub.style.fontSize = '13px';
            sub.style.color = '#555';
            heading.appendChild(sub);
        }
        page.appendChild(heading);

        const lyrics = this.content().nativeElement.cloneNode(true) as HTMLElement;
        lyrics.style.columnGap = '2rem';
        lyrics.style.padding = '0';
        lyrics.style.margin = '0';
        lyrics.style.height = 'auto';
        lyrics.style.maxHeight = 'none';
        lyrics.style.overflow = 'visible';
        // Canvas/PDF render ignores CSS variables from the live app stylesheet context in some cases,
        // so inline the key colors for the cloned content.
        lyrics.querySelectorAll<HTMLElement>('.chord').forEach((el) => {
            el.style.color = '#b4231a';
        });
        lyrics.querySelectorAll<HTMLElement>('.section').forEach((el) => {
            el.style.color = '#6a6f85';
        });
        page.appendChild(lyrics);

        document.body.appendChild(page);

        // Fit lyrics so the whole page (heading + lyrics) stays within one A4 page.
        const maxColumns = Math.min(MaxColumns, Math.max(1, Math.floor(widthPx / MinColumnWidth)));
        const result = fitToPage(
            (fontSize, columns) => {
                lyrics.style.fontSize = `${fontSize}px`;
                lyrics.style.columnCount = String(columns);
                return page.scrollHeight <= heightPx + 2 && page.scrollWidth <= widthPx + 2;
            },
            {
                minFontSize: MinFontSize,
                maxFontSize: MaxFontSize,
                maxColumns,
                step: 0.5,
            },
        );
        // Re-apply the winning size (fitToPage leaves the last tried value behind).
        lyrics.style.fontSize = `${result.fontSize}px`;
        lyrics.style.columnCount = String(result.columns);
        lyrics.style.overflow = 'hidden';

        return {page, cleanup: () => page.remove()};
    }

    protected remove(): void {
        let key: MessageKey = 'deleteSongConfirm';
        if (this.song().demo) {
            key = 'hideDemoConfirm';
        } else if (this.library.session()) {
            key = 'deleteSharedSongConfirm';
        }
        if (confirm(t(key, {title: this.song().title}))) {
            this.library.deleteSong(this.song().id);
        }
    }
}
