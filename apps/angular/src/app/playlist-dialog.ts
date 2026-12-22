import {ChangeDetectionStrategy, Component, computed, inject, output, signal} from '@angular/core';
import {t} from './i18n/i18n';
import {Library} from './library';
import {MaxPlaylistName} from './playlist-import';
import {visibleSongs} from './song-utils';

/** Modal for a new playlist: its name plus a searchable list of songs to tick into it. */
@Component({
    selector: 'app-playlist-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'(keydown.escape)': 'closed.emit()'},
    template: `
        <div class="modal-backdrop" (click)="backdropClick($event)">
            <form class="modal" role="dialog" aria-modal="true" [attr.aria-label]="t('newPlaylist')" (submit)="create($event)">
                <h2>{{ t('newPlaylist') }}</h2>
                <input
                    #nameInput
                    type="text"
                    [attr.aria-label]="t('playlistName')"
                    [placeholder]="t('playlistName')"
                    autofocus
                    [maxLength]="maxName"
                    [value]="name()"
                    (input)="name.set(nameInput.value)"
                />
                <input
                    type="search"
                    [attr.aria-label]="t('searchPlaylistSongs')"
                    [placeholder]="t('searchPlaceholder')"
                    [value]="query()"
                    (input)="query.set($any($event.target).value)"
                />
                <p class="muted" role="status">{{ t('selectedCount', {selected: selected().size, total: library.songs().length}) }}</p>
                <ul class="pick-list">
                    @for (song of results(); track song.id) {
                        <li>
                            <label class="grow">
                                <input type="checkbox" [checked]="selected().has(song.id)" (change)="toggle(song.id)" />
                                {{ song.title }}
                                @if (song.subtitle) {
                                    <small class="muted">{{ song.subtitle }}</small>
                                }
                            </label>
                        </li>
                    } @empty {
                        <li class="muted">{{ t('noSongs') }}</li>
                    }
                </ul>
                <div class="actions">
                    <button type="submit" class="primary" [disabled]="!canCreate()">{{ t('create') }}</button>
                    <button type="button" (click)="closed.emit()">{{ t('cancel') }}</button>
                </div>
            </form>
        </div>
    `,
    styles: `
        .pick-list {
            max-height: 40dvh;
            overflow: auto;
        }
        .pick-list label {
            display: flex;
            align-items: baseline;
            gap: 0.5rem;
            cursor: pointer;
        }
    `,
})
export class PlaylistDialog {
    protected readonly t = t;
    protected readonly library = inject(Library);
    public readonly closed = output<void>();

    protected readonly maxName = MaxPlaylistName;
    protected readonly name = signal('');
    protected readonly query = signal('');
    protected readonly selected = signal<ReadonlySet<string>>(new Set());
    protected readonly results = computed(() => visibleSongs(this.library.songs(), undefined, this.query()));
    protected readonly canCreate = computed(() => !!this.name().trim());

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

    protected async create(event: Event): Promise<void> {
        event.preventDefault();
        if (!this.canCreate()) {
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
