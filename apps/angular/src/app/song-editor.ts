import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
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
export class SongEditor {
  readonly song = input.required<SongEntry>();
  /** Emits the edited source. */
  readonly save = output<string>();
  readonly discard = output<void>();

  protected readonly source = linkedSignal(() => this.song().source);
  protected readonly preview = computed(() => parseSpt(this.source(), this.song().title));
  protected readonly dirty = computed(() => this.source() !== this.song().source);

  protected value(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }
}
