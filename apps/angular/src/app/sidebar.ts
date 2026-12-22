import {afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, inject, output, signal} from '@angular/core';
import {BuildInfo} from './build-info';
import {t} from './i18n/i18n';
import {Icon} from './icon';
import {Library} from './library';
import {LibraryBar} from './library-bar';
import type {SongEntry} from './models';
import {PlaylistDialog} from './playlist-dialog';
import {exportSongsAsPdf, exportSongsAsSpt, exportSongsAsZip, printSongs} from './song-export';
import {UppercasePreference} from './uppercase-preference';

/** Left panel: search, playlist selector/management and the song list. */
@Component({
    selector: 'app-sidebar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibraryBar, PlaylistDialog, Icon],
    templateUrl: './sidebar.html',
    styleUrl: './sidebar.css',
})
export class Sidebar {
    protected readonly t = t;
    protected readonly build = BuildInfo;
    protected readonly library = inject(Library);
    private readonly uppercase = inject(UppercasePreference);
    public readonly newSong = output<void>();
    public readonly importFiles = output<Array<File>>();
    public readonly picked = output<void>();

    protected readonly canReorder = computed(() => !!this.library.activePlaylist() && !this.library.query().trim());
    protected readonly selecting = signal(false);
    protected readonly selectedIds = signal<ReadonlySet<string>>(new Set());
    protected readonly selectedCount = computed(() => this.selectedIds().size);
    protected readonly busy = signal(false);
    protected readonly busyLabel = signal('');
    protected readonly busyProgress = signal<{done: number; total: number} | null>(null);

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

    protected toggleSelecting(): void {
        this.selecting.update((v) => !v);
        if (!this.selecting()) {
            this.selectedIds.set(new Set());
        }
    }

    protected toggleSelected(id: string): void {
        this.selectedIds.update((set) => {
            const next = new Set(set);
            if (!next.delete(id)) {
                next.add(id);
            }
            return next;
        });
    }

    protected isSelected(id: string): boolean {
        return this.selectedIds().has(id);
    }

    protected selectAllVisible(): void {
        this.selectedIds.set(new Set(this.library.visible().map((s) => s.id)));
    }

    protected selectedSongs(): Array<SongEntry> {
        const ids = this.selectedIds();
        // Keep the order the user sees (current playlist/filter), then any remaining selected songs.
        const visible = this.library.visible().filter((s) => ids.has(s.id));
        const seen = new Set(visible.map((s) => s.id));
        const rest = this.library.songs().filter((s) => ids.has(s.id) && !seen.has(s.id));
        return [...visible, ...rest];
    }

    private async runBusy<T>(label: string, work: () => Promise<T> | T): Promise<T | undefined> {
        if (this.busy()) {
            return undefined;
        }
        this.busy.set(true);
        this.busyLabel.set(label);
        this.busyProgress.set(null);
        // Let the spinner render before synchronous work (e.g. ZIP building).
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        try {
            return await work();
        } finally {
            this.busy.set(false);
            this.busyLabel.set('');
            this.busyProgress.set(null);
        }
    }

    protected async exportZip(): Promise<void> {
        const songs = this.selectedSongs();
        if (!songs.length) {
            return;
        }
        await this.runBusy(t('exportZip'), async () => {
            exportSongsAsZip(songs);
        });
    }

    protected async exportSpt(): Promise<void> {
        const songs = this.selectedSongs();
        if (!songs.length) {
            return;
        }
        await this.runBusy(t('exportSpt'), async () => {
            exportSongsAsSpt(songs);
        });
    }

    protected async exportPdf(): Promise<void> {
        const songs = this.selectedSongs();
        if (!songs.length) {
            return;
        }
        await this.runBusy(t('exportPdf'), async () => {
            this.busyProgress.set({done: 0, total: songs.length});
            await exportSongsAsPdf(songs, this.uppercase.enabled(), undefined, (done, total) => this.busyProgress.set({done, total}));
        });
    }

    protected async printSelected(): Promise<void> {
        const songs = this.selectedSongs();
        if (!songs.length) {
            return;
        }
        await this.runBusy(t('print'), async () => {
            printSongs(songs, this.uppercase.enabled());
        });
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
