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
import { parseSpt, transposeSong, type FitResult } from '@song-presenter/core';
import { FIT_ENVIRONMENT, FitPreference, observeResize, runFit } from './fit-layout';
import { HistoryDialog } from './history-dialog';
import { Library } from './library';
import { SYNC_LABELS } from './shared/conflict';
import { SongEntry } from './models';
import { Screen } from './screen';
import { isEditableTarget, keyDirection, neighbourId } from './song-navigation';
import { classifySwipe } from './swipe';
import { SongLines } from './song-lines';
import { UppercasePreference } from './uppercase-preference';

const MIN_FONT = 12;
const MAX_FONT = 40;

/** Presentation mode: transposable, zoomable lyrics with chords plus the song's toolbar. */
@Component({
  selector: 'app-song-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SongLines, HistoryDialog],
  templateUrl: './song-view.html',
  styleUrl: './song-view.css',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class SongView {
  protected readonly library = inject(Library);
  protected readonly screen = inject(Screen);

  readonly song = input.required<SongEntry>();
  readonly edit = output<void>();
  readonly exportSong = output<void>();

  protected readonly fitPreference = inject(FitPreference);
  protected readonly uppercasePreference = inject(UppercasePreference);
  protected readonly uppercase = this.uppercasePreference.enabled;
  private readonly destroyRef = inject(DestroyRef);
  private readonly fitEnvironment = inject(FIT_ENVIRONMENT);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly content = viewChild.required<unknown, ElementRef<HTMLElement>>('lyrics', {
    read: ElementRef,
  });

  protected readonly fontSize = signal(22);
  /** Last computed fit; committed after the real element was already styled with it. */
  protected readonly fit = signal<FitResult>(
    { fontSize: 22, columns: 1, fits: true },
    { equal: (a, b) => a.fontSize === b.fontSize && a.columns === b.columns && a.fits === b.fits },
  );
  /** Bumped by the resize observer to trigger a refit. */
  private readonly resized = signal(0);

  protected readonly fitting = this.fitPreference.enabled;
  protected readonly effectiveFontSize = computed(() =>
    this.fitting() ? this.fit().fontSize : this.fontSize(),
  );
  protected readonly effectiveColumns = computed(() => (this.fitting() ? this.fit().columns : 1));
  /** Without a fit (switch off, or even the smallest font is too big) the song scrolls. */
  protected readonly scrollable = computed(() => !this.fitting() || !this.fit().fits);

  /** Transposition resets whenever another song is shown. */
  protected readonly semitones = linkedSignal<string, number>({
    source: () => this.song().id,
    computation: () => 0,
  });

  constructor() {
    afterNextRender(() => {
      const stop = observeResize(this.stage().nativeElement, () =>
        this.resized.update((n) => n + 1),
      );
      this.destroyRef.onDestroy(stop);
    });
    // Runs after each render that followed a change of any signal read here, before the browser paints.
    afterRenderEffect(() => {
      if (!this.fitting()) return;
      this.rendered(); // song or transposition changed: text and chords differ
      this.uppercase(); // capitals are wider
      this.screen.fullscreen();
      this.resized();
      this.fit.set(
        runFit(this.stage().nativeElement, this.content().nativeElement, this.fitEnvironment),
      );
    });
  }

  protected readonly rendered = computed(() =>
    transposeSong(parseSpt(this.song().source, this.song().title), this.semitones()),
  );

  protected readonly transposeLabel = computed(() => {
    const n = this.semitones();
    return n > 0 ? `+${n}` : `${n}`;
  });

  protected readonly historyOpen = signal(false);
  protected readonly syncLabel = computed(() => {
    const session = this.library.session();
    return session ? SYNC_LABELS[session.songSync(this.song().id)] : '';
  });

  protected restoreRevision(source: string): void {
    this.historyOpen.set(false);
    void this.library.saveSong(this.song().id, source);
  }

  protected readonly otherPlaylists = computed(() =>
    this.library.playlists().filter((p) => !p.songIds.includes(this.song().id)),
  );

  /** Active touch/pen pointers of the current gesture, and its start. */
  private readonly touches = new Set<number>();
  private gesture: { x: number; y: number; time: number; pointers: number } | null = null;

  /** Shows the neighbouring song of the visible sidebar list; returns whether it changed. */
  private navigate(direction: -1 | 1): boolean {
    const ids = this.library.visible().map((s) => s.id);
    const next = neighbourId(ids, this.library.selectedId(), direction);
    if (next === null) return false;
    this.library.select(next);
    return true;
  }

  protected onKeydown(event: KeyboardEvent): void {
    const direction = keyDirection(event);
    if (direction === null || isEditableTarget(event.target)) return;
    if (this.navigate(direction)) event.preventDefault();
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse') return;
    this.touches.add(event.pointerId);
    if (this.gesture) {
      this.gesture.pointers = Math.max(this.gesture.pointers, this.touches.size);
    } else if (!(
      event.target instanceof Element && event.target.closest('button, input, a, select, textarea')
    )) {
      this.gesture = { x: event.clientX, y: event.clientY, time: event.timeStamp, pointers: 1 };
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    if (!this.touches.delete(event.pointerId)) return;
    const start = this.gesture;
    if (this.touches.size > 0 || !start) {
      if (this.touches.size === 0) this.gesture = null;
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
    if (direction !== null) this.navigate(direction);
  }

  protected onPointerCancel(event: PointerEvent): void {
    this.touches.delete(event.pointerId);
    if (this.touches.size === 0) this.gesture = null;
  }

  protected zoom(delta: number): void {
    this.fontSize.update((size) => Math.min(MAX_FONT, Math.max(MIN_FONT, size + delta)));
  }

  protected transpose(delta: number): void {
    this.semitones.update((n) => n + delta);
  }

  protected addToPlaylist(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (select.value) void this.library.addToPlaylist(select.value, this.song().id);
    select.value = '';
  }

  protected print(): void {
    const previous = document.title;
    document.title = this.song().title || previous;
    const restore = () => {
      document.title = previous;
    };
    window.addEventListener('afterprint', restore, { once: true });
    window.print();
    // Some browsers don't fire afterprint reliably; restore after a tick as fallback.
    setTimeout(restore, 1000);
  }

  protected remove(): void {
    const label = this.song().demo
      ? 'Skrýt ukázkovou píseň'
      : this.library.session()
        ? 'Smazat píseň (půjde obnovit z koše)'
        : 'Smazat píseň';
    if (confirm(`${label} „${this.song().title}“?`)) void this.library.deleteSong(this.song().id);
  }
}
