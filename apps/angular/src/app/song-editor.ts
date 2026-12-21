import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  OnDestroy,
  OnInit,
  output,
  untracked,
} from '@angular/core';
import { Library } from './library';
import { parseSpt } from '@song-presenter/core';
import { SongEntry } from './models';
import { SongLines } from './song-lines';

/** Editor mode: raw `.spt` textarea (title included) with a live preview and explicit Save / Cancel. */
@Component({
  selector: 'app-song-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SongLines],
  templateUrl: './song-editor.html',
  styleUrl: './song-editor.css',
})
export class SongEditor implements OnInit, OnDestroy {
  private readonly library = inject(Library);
  readonly song = input.required<SongEntry>();
  /** Emits the edited source. */
  readonly save = output<string>();
  readonly discard = output<void>();

  protected readonly source = linkedSignal(() => this.song().source);
  protected readonly preview = computed(() => parseSpt(this.source(), this.song().title));
  protected readonly dirty = computed(() => this.source() !== this.song().source);

  /** The remote song moved on while editing (shared libraries only). */
  protected readonly remoteAhead = computed(() => !!this.library.session()?.remoteAhead());

  constructor() {
    // Keeps the typed text in local storage until the write is acknowledged (shared libraries).
    effect(() => {
      const text = this.source();
      if (!this.dirty()) return;
      // setDraft reads and writes the session's `editing` signal: untracked, or the effect re-triggers itself forever.
      untracked(() => this.library.session()?.setDraft(this.song().id, text));
    });
  }

  ngOnInit(): void {
    this.library.session()?.beginEdit(this.song().id);
  }

  ngOnDestroy(): void {
    this.library.session()?.endEdit(this.song().id);
  }

  protected value(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }
}
