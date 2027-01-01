import {afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, inject, output, signal} from '@angular/core';
import {BuildInfo} from '../build-info';
import {t} from '../i18n/i18n';
import {Icon} from '../icon/icon';
import {Library} from '../library';
import {LibraryBar} from '../library-bar/library-bar';
import type {SongEntry} from '../models';
import {OpenPlaylistDialog} from '../open-playlist-dialog/open-playlist-dialog';
import {PlaylistDialog} from '../playlist-dialog/playlist-dialog';
import {Sharing} from '../sharing';
import {exportSongsAsPdf, exportSongsAsSpt, exportSongsAsZip, printSongs} from '../song-export';
import {UppercasePreference} from '../uppercase-preference';

/** Left panel: search, playlist selector/management and the song list. */
@Component({
    selector: 'app-sidebar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'(document:click)': 'closeMenuOnOutsideClick($event)', '(keydown.escape)': 'menuOpen.set(false)'},
    imports: [LibraryBar, PlaylistDialog, OpenPlaylistDialog, Icon],
    templateUrl: './sidebar.html',
    styleUrl: './sidebar.css',
})
export class Sidebar {
    protected readonly t = t;
    protected readonly build = BuildInfo;
    protected readonly library = inject(Library);
    private readonly sharing = inject(Sharing);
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

    /** Picking a playlist clears the search so the whole playlist (or all songs) is shown. */
    protected selectPlaylist(event: Event): void {
        this.library.query.set('');
        this.library.activePlaylistId.set((event.target as HTMLSelectElement).value || null);
    }

    protected readonly shareMessage = signal<string | null>(null);
    private shareTimer: ReturnType<typeof setTimeout> | undefined;

    /** Link to the active playlist; null for local playlists, which only exist on this device. */
    protected readonly shareLink = computed(() => {
        const playlist = this.library.activePlaylist();
        return playlist ? this.sharing.shareLink(playlist.id) : null;
    });

    protected async sharePlaylist(): Promise<void> {
        const link = this.shareLink();
        if (!link) {
            return;
        }
        let message = t('playlistLinkCopied');
        try {
            await navigator.clipboard.writeText(link);
        } catch {
            // No clipboard access (insecure context or denied): let the user copy it by hand.
            prompt(t('copyFailed'), link);
            message = '';
        }
        this.shareMessage.set(message || null);
        clearTimeout(this.shareTimer);
        this.shareTimer = setTimeout(() => this.shareMessage.set(null), 4000);
    }

    protected readonly creatingPlaylist = signal(false);
    protected readonly editingPlaylist = signal(false);

    /** Playlists offered for bulk add, the active one first. */
    protected readonly playlistChoices = computed(() => {
        const activeId = this.library.activePlaylistId();
        const all = this.library.playlists();
        return [...all.filter((p) => p.id === activeId), ...all.filter((p) => p.id !== activeId)];
    });

    /** Adds the selected songs (in the order shown) that the chosen playlist does not have yet; the selection stays. */
    protected async addSelectedToPlaylist(event: Event): Promise<void> {
        const select = event.target as HTMLSelectElement;
        const playlistId = select.value;
        select.value = '';
        const ids = this.selectedSongs().map((s) => s.id);
        if (playlistId && ids.length) {
            await this.library.addSongsToPlaylist(playlistId, ids);
        }
    }

    protected readonly openingPlaylistLink = signal(false);
    protected readonly menuOpen = signal(false);

    /** Runs an entry of the playlist actions menu and closes it. */
    protected async playlistAction(action: 'open' | 'rename' | 'edit' | 'share' | 'delete'): Promise<void> {
        this.menuOpen.set(false);
        switch (action) {
            case 'open':
                this.openingPlaylistLink.set(true);
                break;
            case 'rename':
                this.renamePlaylist();
                break;
            case 'edit':
                this.editingPlaylist.set(true);
                break;
            case 'share':
                await this.sharePlaylist();
                break;
            case 'delete':
                this.deletePlaylist();
                break;
        }
    }

    protected closeMenuOnOutsideClick(event: Event): void {
        if (this.menuOpen() && !(event.target as Element).closest('.split')) {
            this.menuOpen.set(false);
        }
    }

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
