import {ChangeDetectionStrategy, Component, effect, inject, signal, untracked} from '@angular/core';
import {AppUpdate} from './app-update';
import {AuthService} from './auth';
import {ConflictDialog} from './conflict-dialog';
import {t} from './i18n/i18n';
import {ImportDialog} from './import-dialog';
import {JoinDialog} from './join-dialog';
import {Library} from './library';
import type {SongEntry} from './models';
import {Sharing} from './sharing';
import {SharingDialog} from './sharing-dialog';
import {Sidebar} from './sidebar';
import {SongEditor} from './song-editor';
import {exportFileName} from './song-utils';
import {SongView} from './song-view';
import {ThemePreference} from './theme-preference';

@Component({
    selector: 'app-root',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [Sidebar, SongView, SongEditor, ConflictDialog, JoinDialog, SharingDialog, ImportDialog],
    templateUrl: './app.html',
    styleUrl: './app.css',
    host: {
        '(dragover)': 'onDragOver($event)',
        '(dragleave)': 'dragging.set(false)',
        '(drop)': 'onDrop($event)',
    },
})
export class App {
    protected readonly t = t;
    protected readonly update = inject(AppUpdate);
    protected readonly library = inject(Library);
    protected readonly sharing = inject(Sharing);
    protected readonly drawerOpen = signal(false);
    protected readonly editing = signal(false);
    protected readonly dragging = signal(false);
    /** Files waiting in the import dialog. */
    protected readonly importing = signal<Array<File> | null>(null);

    public constructor() {
        inject(ThemePreference);
        inject(AuthService).start();
        this.sharing.init();
        this.library.load();

        // Follow the active live session leader (song/playlist selection).
        effect(() => {
            const session = this.library.session();
            const live = session?.activeLeader();
            if (!(session && live && session.following()) || session.isLeader()) {
                return;
            }
            const songId = live.songId;
            const playlistId = live.playlistId;
            untracked(() => {
                if (playlistId && session.playlists().some((p) => p.id === playlistId)) {
                    if (this.library.activePlaylistId() !== playlistId) {
                        this.library.activePlaylistId.set(playlistId);
                    }
                }
                if (songId && this.library.selectedId() !== songId && session.entries().some((s) => s.id === songId)) {
                    this.library.select(songId);
                    this.editing.set(false);
                }
            });
        });
    }

    protected async newSong(): Promise<void> {
        const id = await this.library.addSong();
        this.library.select(id);
        this.editing.set(true);
        this.drawerOpen.set(false);
    }

    protected async save(id: string, source: string): Promise<void> {
        await this.library.saveSong(id, source);
        // A conflict keeps the editor open so the text is not lost while the user decides.
        if (!this.library.session()?.conflict()) {
            this.editing.set(false);
        }
    }

    protected discardEdit(id: string): void {
        this.library.session()?.discardDraft(id);
        this.editing.set(false);
    }

    protected pickedSong(): void {
        this.editing.set(false);
        this.drawerOpen.set(false);
        const session = this.library.session();
        if (session?.following() && session.activeLeader() && !session.isLeader()) {
            session.setFollowing(false);
        }
    }

    protected exportSong(song: SongEntry): void {
        const url = URL.createObjectURL(new Blob([song.source], {type: 'text/plain;charset=utf-8'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = exportFileName(song.title);
        link.click();
        URL.revokeObjectURL(url);
    }

    protected import(files: Array<File>): void {
        if (files.length) {
            this.importing.set(files);
        }
    }

    protected importDone(): void {
        this.importing.set(null);
        this.editing.set(false);
    }

    protected onDragOver(event: DragEvent): void {
        if (event.dataTransfer?.types.includes('Files')) {
            event.preventDefault();
            this.dragging.set(true);
        }
    }

    protected onDrop(event: DragEvent): void {
        event.preventDefault();
        this.dragging.set(false);
        this.import([...(event.dataTransfer?.files ?? [])]);
    }
}
