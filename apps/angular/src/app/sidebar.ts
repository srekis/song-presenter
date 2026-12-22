import {afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, inject, output, signal} from '@angular/core';
import {t} from './i18n/i18n';
import {LanguageSwitcher} from './language-switcher';
import {Library} from './library';
import {LibraryBar} from './library-bar';
import {PlaylistDialog} from './playlist-dialog';

/** Left panel: search, playlist selector/management and the song list. */
@Component({
    selector: 'app-sidebar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibraryBar, LanguageSwitcher, PlaylistDialog],
    templateUrl: './sidebar.html',
    styleUrl: './sidebar.css',
})
export class Sidebar {
    protected readonly t = t;
    protected readonly library = inject(Library);
    public readonly newSong = output<void>();
    public readonly importFiles = output<Array<File>>();
    public readonly picked = output<void>();

    protected readonly canReorder = computed(() => !!this.library.activePlaylist() && !this.library.query().trim());

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    public constructor() {
        // Keeps the selected item visible when the selection changes (e.g. by arrows or swipe).
        afterRenderEffect(() => {
            this.library.selectedId();
            this.library.visible();
            this.host.nativeElement.querySelector('li.selected')?.scrollIntoView?.({block: 'nearest'});
        });
    }

    protected pick(id: string): void {
        this.library.select(id);
        this.picked.emit();
    }

    protected selectPlaylist(event: Event): void {
        this.library.activePlaylistId.set((event.target as HTMLSelectElement).value || null);
    }

    protected readonly creatingPlaylist = signal(false);

    protected renamePlaylist(): void {
        const playlist = this.library.activePlaylist();
        const name = playlist && prompt(t('renamePlaylistPrompt'), playlist.name);
        if (playlist && name) {
            this.library.renamePlaylist(playlist.id, name);
        }
    }

    protected deletePlaylist(): void {
        const playlist = this.library.activePlaylist();
        if (playlist && confirm(t('deletePlaylistConfirm', {name: playlist.name}))) {
            this.library.deletePlaylist(playlist.id);
        }
    }

    protected move(songId: string, direction: -1 | 1): void {
        const playlist = this.library.activePlaylist();
        if (playlist) {
            this.library.moveInPlaylist(playlist.id, songId, direction);
        }
    }

    protected onFiles(event: Event): void {
        const input = event.target as HTMLInputElement;
        this.importFiles.emit([...(input.files ?? [])]);
        input.value = '';
    }
}
