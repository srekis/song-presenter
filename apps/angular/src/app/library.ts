import { Injectable, computed, inject, signal } from '@angular/core';
import { DEMO_SONGS } from './demo-songs';
import { Playlist, StoredSong } from './models';
import * as pl from './playlist';
import { chunk, UPLOAD_CHUNK } from './shared/chunk';
import { SharedSession } from './shared/shared-session';
import { SongStorage } from './storage';
import {
  DEFAULT_TITLE,
  describeSong,
  mergeSongs,
  NEW_SONG_SOURCE,
  visibleSongs,
} from './song-utils';

export interface ImportSong {
  fileName: string;
  title: string;
  source: string;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  /** Songs sent to a shared library that the server has not acknowledged yet (offline). */
  queued: number;
  failures: { fileName: string; message: string }[];
  /** Id of the last song stored in the local library. */
  lastId: string | undefined;
  /** Aligned with the imported list: the stored (or identical existing) song id, undefined on failure. */
  ids: (string | undefined)[];
}

function describe(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Uložení se nezdařilo';
}

function newId(): string {
  return crypto.randomUUID();
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id)
    ? list.map((x) => (x.id === item.id ? item : x))
    : [...list, item];
}

/** Single source of truth for songs, playlists and the list selection; persists through SongStorage. */
@Injectable({ providedIn: 'root' })
export class Library {
  private readonly storage = inject(SongStorage);
  private readonly demos = inject(DEMO_SONGS);
  private readonly stored = signal<StoredSong[]>([]);

  private readonly localPlaylists = signal<Playlist[]>([]);
  /** The active shared library, or null for the local one. */
  readonly session = signal<SharedSession | null>(null);
  /** A shared library was chosen but is not connected yet; shown as loading instead of local songs. */
  readonly connecting = signal(false);
  readonly query = signal('');
  readonly activePlaylistId = signal<string | null>(null);
  readonly selectedId = signal<string | null>(null);
  readonly loaded = signal(false);

  readonly playlists = computed(() => this.session()?.playlists() ?? this.localPlaylists());
  readonly songs = computed(() => {
    const session = this.session();
    if (session) return session.entries();
    return this.connecting() ? [] : mergeSongs(this.demos, this.stored());
  });
  readonly activePlaylist = computed(() =>
    this.playlists().find((p) => p.id === this.activePlaylistId()),
  );
  readonly visible = computed(() =>
    visibleSongs(this.songs(), this.activePlaylist(), this.query()),
  );
  readonly selected = computed(() => this.songs().find((s) => s.id === this.selectedId()));
  readonly hasHiddenDemos = computed(
    () => !this.session() && this.stored().some((s) => this.isDemo(s.id)),
  );
  /** User songs of the local library (for uploading into a shared one). */
  readonly localUserSongs = computed(() =>
    this.stored().filter((s) => !s.hidden && !this.isDemo(s.id)),
  );

  async load(): Promise<void> {
    const [songs, playlists] = await Promise.all([
      this.storage.getAll<StoredSong>('songs'),
      this.storage.getAll<Playlist>('playlists'),
    ]);
    this.stored.set(songs);
    this.localPlaylists.set(playlists.sort((a, b) => a.name.localeCompare(b.name, 'cs')));
    this.loaded.set(true);
  }

  select(id: string | null): void {
    this.selectedId.set(id);
  }

  /** Switches between the local library (null) and a shared one. */
  useSession(session: SharedSession | null): void {
    this.session()?.stop();
    this.session.set(session);
    this.connecting.set(false);
    this.selectedId.set(null);
    this.activePlaylistId.set(null);
    this.query.set('');
  }

  /** Adds a user song; its title comes from the source's `{title:}`, else `fallbackTitle`. */
  async addSong(source = NEW_SONG_SOURCE, fallbackTitle = ''): Promise<string> {
    const session = this.session();
    if (session) return session.addSong(source, fallbackTitle);
    const id = newId();
    await this.putSong({ id, title: describeSong(source, fallbackTitle).title, source });
    return id;
  }

  /** Saves edited source; for a demo song this stores an override. */
  async saveSong(id: string, source: string): Promise<void> {
    const session = this.session();
    if (session) {
      session.saveSong(id, source);
      return;
    }
    const previous = this.songs().find((s) => s.id === id)?.title ?? DEFAULT_TITLE;
    await this.putSong({ id, title: describeSong(source, previous).title, source });
  }

  /** Deletes a user song; a demo song is hidden instead. */
  async deleteSong(id: string): Promise<void> {
    const session = this.session();
    if (session) {
      session.deleteSong(id);
      if (this.selectedId() === id) this.selectedId.set(null);
      return;
    }
    if (this.isDemo(id)) {
      await this.putSong({ id, title: '', source: '', hidden: true });
    } else {
      this.stored.update((list) => list.filter((s) => s.id !== id));
      await this.storage.remove('songs', id);
    }
    for (const playlist of this.playlists()) {
      if (playlist.songIds.includes(id)) await this.putPlaylist(pl.removeSong(playlist, id));
    }
    if (this.selectedId() === id) this.selectedId.set(null);
  }

  /** Drops all demo overrides and tombstones so the original demo songs return. */
  async restoreDemos(): Promise<void> {
    const ids = this.stored()
      .filter((s) => this.isDemo(s.id))
      .map((s) => s.id);
    this.stored.update((list) => list.filter((s) => !ids.includes(s.id)));
    await Promise.all(ids.map((id) => this.storage.remove('songs', id)));
  }

  /**
   * Adds validated songs to the current library. Local songs are stored one by one; for a shared
   * library they are uploaded in chunks of UPLOAD_CHUNK, so a failing chunk does not lose the rest.
   */
  async importSongs(
    songs: ImportSong[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<ImportResult> {
    const result: ImportResult = {
      imported: 0,
      skipped: 0,
      queued: 0,
      failures: [],
      lastId: undefined,
      ids: songs.map(() => undefined),
    };
    const session = this.session();
    let done = 0;
    if (session) {
      for (const part of chunk(songs, UPLOAD_CHUNK)) {
        try {
          const { uploaded, skipped, queued, ids } = await session.uploadSongs(
            part.map((s) => ({ title: s.title, source: s.source })),
          );
          result.imported += uploaded;
          result.skipped += skipped;
          result.queued += queued;
          ids.forEach((id, i) => (result.ids[done + i] = id));
        } catch (error) {
          result.failures.push(
            ...part.map((s) => ({ fileName: s.fileName, message: describe(error) })),
          );
        }
        done += part.length;
        onProgress?.(done, songs.length);
      }
      return result;
    }
    for (const [i, song] of songs.entries()) {
      try {
        result.lastId = await this.addSong(song.source, song.title);
        result.ids[i] = result.lastId;
        result.imported++;
      } catch (error) {
        result.failures.push({ fileName: song.fileName, message: describe(error) });
      }
      onProgress?.(++done, songs.length);
    }
    return result;
  }

  /** Shows the whole library again, so freshly imported songs are not hidden by a filter. */
  showAll(): void {
    this.activePlaylistId.set(null);
    this.query.set('');
  }

  async createPlaylist(name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    const session = this.session();
    if (session) {
      const id = session.createPlaylist(trimmed);
      if (id) this.activePlaylistId.set(id);
      return;
    }
    const playlist: Playlist = { id: newId(), name: trimmed, songIds: [] };
    await this.putPlaylist(playlist);
    this.activePlaylistId.set(playlist.id);
  }

  /**
   * Creates a playlist with the given songs without making it the active one.
   * Returns its id, or null when a shared library rejected the plan.
   */
  async createPlaylistWithSongs(name: string, songIds: string[]): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const session = this.session();
    if (session) return session.createPlaylist(trimmed, songIds);
    const playlist: Playlist = { id: newId(), name: trimmed, songIds: [...songIds] };
    await this.putPlaylist(playlist);
    return playlist.id;
  }

  async renamePlaylist(id: string, name: string): Promise<void> {
    await this.updatePlaylist(id, (p) => pl.renamePlaylist(p, name));
  }

  async deletePlaylist(id: string): Promise<void> {
    const session = this.session();
    if (session) session.deletePlaylist(id);
    else {
      this.localPlaylists.update((list) => list.filter((p) => p.id !== id));
      await this.storage.remove('playlists', id);
    }
    if (this.activePlaylistId() === id) this.activePlaylistId.set(null);
  }

  async addToPlaylist(playlistId: string, songId: string): Promise<void> {
    await this.updatePlaylist(playlistId, (p) => pl.addSong(p, songId));
  }

  async removeFromPlaylist(playlistId: string, songId: string): Promise<void> {
    await this.updatePlaylist(playlistId, (p) => pl.removeSong(p, songId));
  }

  async moveInPlaylist(playlistId: string, songId: string, direction: -1 | 1): Promise<void> {
    await this.updatePlaylist(playlistId, (p) => pl.moveSong(p, songId, direction));
  }

  private isDemo(id: string): boolean {
    return this.demos.some((d) => d.id === id);
  }

  private async putSong(song: StoredSong): Promise<void> {
    this.stored.update((list) => upsert(list, song));
    await this.storage.put('songs', song);
  }

  private async updatePlaylist(id: string, change: (p: Playlist) => Playlist): Promise<void> {
    const current = this.playlists().find((p) => p.id === id);
    if (!current) return;
    const next = change(current);
    if (next === current) return;
    const session = this.session();
    if (session) session.savePlaylist(next);
    else await this.putPlaylist(next);
  }

  private async putPlaylist(playlist: Playlist): Promise<void> {
    this.localPlaylists.update((list) => upsert(list, playlist));
    await this.storage.put('playlists', playlist);
  }
}
