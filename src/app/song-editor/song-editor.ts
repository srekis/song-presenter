import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
    type OnDestroy,
    type OnInit,
    output,
    untracked,
} from '@angular/core';
import {parseSpt} from '@song-presenter/core';
import {t} from '../i18n/i18n';
import {Library} from '../library';
import type {SongEntry} from '../models';
import {SongLines} from '../song-lines/song-lines';

/** Editor mode: raw `.spt` textarea (title included) with a live preview and explicit Save / Cancel. */
@Component({
    selector: 'app-song-editor',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SongLines],
    templateUrl: './song-editor.html',
    styleUrl: './song-editor.css',
})
export class SongEditor implements OnInit, OnDestroy {
    protected readonly t = t;
    private readonly library = inject(Library);
    public readonly song = input.required<SongEntry>();
    /** Emits the edited source. */
    public readonly save = output<string>();
    public readonly discard = output<void>();

    protected readonly source = linkedSignal(() => this.song().source);
    protected readonly preview = computed(() => parseSpt(this.source(), this.song().title));
    protected readonly dirty = computed(() => this.source() !== this.song().source);

    /** The remote song moved on while editing (shared libraries only). */
    protected readonly remoteAhead = computed(() => !!this.library.session()?.remoteAhead());

    public constructor() {
        // Keeps the typed text in local storage until the write is acknowledged (shared libraries).
        effect(() => {
            const text = this.source();
            if (!this.dirty()) {
                return;
            }
            // setDraft reads and writes the session's `editing` signal: untracked, or the effect re-triggers itself forever.
            untracked(() => this.library.session()?.setDraft(this.song().id, text));
        });
    }

    public ngOnInit(): void {
        this.library.session()?.beginEdit(this.song().id);
    }

    public ngOnDestroy(): void {
        this.library.session()?.endEdit(this.song().id);
    }

    protected value(event: Event): string {
        return (event.target as HTMLTextAreaElement).value;
    }
}
