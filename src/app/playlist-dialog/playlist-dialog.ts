import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    input,
    type OnInit,
    output,
    signal,
    viewChild,
} from '@angular/core';
import {t} from '../i18n/i18n';
import {Library} from '../library';
import {MaxPlaylistName} from '../playlist-import';
import {visibleSongs} from '../song-utils';

/** Modal for a new playlist, or (with `playlistId`) for editing one: its name plus a searchable list of songs to tick. */
@Component({
    selector: 'app-playlist-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'(keydown.escape)': 'closed.emit()'},
    templateUrl: './playlist-dialog.html',
    styleUrl: './playlist-dialog.css',
})
export class PlaylistDialog implements OnInit {
    protected readonly t = t;
    protected readonly library = inject(Library);
    public readonly closed = output<void>();
    /** Id of the playlist to edit; leave unset to create a new one. */
    public readonly playlistId = input<string | null>(null);

    private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput');
    protected readonly maxName = MaxPlaylistName;
    protected readonly name = signal('');
    protected readonly query = signal('');
    protected readonly selected = signal<ReadonlySet<string>>(new Set());
    protected readonly results = computed(() => visibleSongs(this.library.songs(), undefined, this.query()));
    protected readonly editing = computed(() => !!this.playlistId());
    protected readonly title = computed(() => (this.editing() ? t('editPlaylist') : t('newPlaylist')));
    protected readonly canCreate = computed(() => !!this.name().trim());

    public constructor() {
        afterNextRender(() => this.nameInput().nativeElement.focus());
    }

    public ngOnInit(): void {
        const playlist = this.library.playlists().find((p) => p.id === this.playlistId());
        if (playlist) {
            this.name.set(playlist.name);
            this.selected.set(new Set(playlist.songIds));
        }
    }

    protected toggle(id: string): void {
        const next = new Set(this.selected());
        if (!next.delete(id)) {
            next.add(id);
        }
        this.selected.set(next);
    }

    protected backdropClick(event: MouseEvent): void {
        if (event.target === event.currentTarget) {
            this.closed.emit();
        }
    }

    protected async save(event: Event): Promise<void> {
        event.preventDefault();
        if (!this.canCreate()) {
            return;
        }
        const playlistId = this.playlistId();
        if (playlistId) {
            const ticked = this.library
                .songs()
                .map((s) => s.id)
                .filter((id) => this.selected().has(id));
            // Ticked ids missing from the library (stale) stay too, so only visible unticking removes songs.
            const stale = [...this.selected()].filter((id) => !ticked.includes(id));
            await this.library.editPlaylist(playlistId, this.name(), [...stale, ...ticked]);
            this.closed.emit();
            return;
        }
        // Keeps the order of the library list, not the order of ticking.
        const ids = this.library
            .songs()
            .map((s) => s.id)
            .filter((id) => this.selected().has(id));
        const id = await this.library.createPlaylistWithSongs(this.name(), ids);
        if (id) {
            this.library.activePlaylistId.set(id);
        }
        this.closed.emit();
    }
}
