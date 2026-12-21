import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Library } from './library';
import { SongEditor } from './song-editor';
import { SongEntry } from './models';
import { exportFileName } from './song-utils';
import { SongView } from './song-view';
import { Sidebar } from './sidebar';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sidebar, SongView, SongEditor],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: {
    '(dragover)': 'onDragOver($event)',
    '(dragleave)': 'dragging.set(false)',
    '(drop)': 'onDrop($event)',
  },
})
export class App {
  protected readonly library = inject(Library);
  protected readonly drawerOpen = signal(false);
  protected readonly editing = signal(false);
  protected readonly dragging = signal(false);

  constructor() {
    void this.library.load();
  }

  protected async newSong(): Promise<void> {
    const id = await this.library.addSong();
    this.library.select(id);
    this.editing.set(true);
    this.drawerOpen.set(false);
  }

  protected async save(id: string, source: string): Promise<void> {
    await this.library.saveSong(id, source);
    this.editing.set(false);
  }

  protected pickedSong(): void {
    this.editing.set(false);
    this.drawerOpen.set(false);
  }

  protected exportSong(song: SongEntry): void {
    const url = URL.createObjectURL(new Blob([song.source], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName(song.title);
    link.click();
    URL.revokeObjectURL(url);
  }

  protected async import(files: File[]): Promise<void> {
    await this.library.importFiles(files);
    this.editing.set(false);
  }

  protected onDragOver(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.dragging.set(true);
    }
  }

  protected async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    this.dragging.set(false);
    await this.import([...(event.dataTransfer?.files ?? [])]);
  }
}
