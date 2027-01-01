import {
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    effect,
    inject,
    input,
    output,
    PendingTasks,
    signal,
    untracked,
} from '@angular/core';
import type {MessageKey} from '../i18n/cs';
import {t} from '../i18n/i18n';
import {readFiles} from '../import-reader';
import {countByStatus, extensionOf, type ImportItem, type ImportStatus, isPlaylistFileName, validateImport} from '../import-validation';
import {type ImportResult, Library} from '../library';
import {isAllSongsList, MaxPlaylistName, type ParsedPlaylist, parsePlaylistFile} from '../playlist-import';
import {
    countResolved,
    type EntryMatch,
    type MatchCandidate,
    matchEntries,
    normalizeName,
    type ResolvedEntry,
    type ResolvedStatus,
    resolveEntries,
} from '../playlist-match';

export type ImportFilter = 'all' | ImportStatus;
type Phase = 'reading' | 'review' | 'saving' | 'done';

/** Message of each match status (translated when shown). */
export const StatusKeys: Record<ResolvedStatus, MessageKey> = {
    exact: 'matchExact',
    approx: 'matchApprox',
    suggested: 'matchSuggested',
    ambiguous: 'matchAmbiguous',
    missing: 'matchMissing',
    manual: 'matchManual',
    skipped: 'matchSkipped',
};

const ItemKeys: Record<ImportStatus, MessageKey> = {ok: 'ok', warning: 'warning', error: 'error'};

export interface PlaylistRow {
    playlist: ParsedPlaylist;
    name: string;
    /** An existing playlist of the target library has the same name. */
    exists: boolean;
    entries: Array<ResolvedEntry>;
    counts: {exact: number; approx: number; suggested: number; missing: number};
}

export interface PlaylistOutcome {
    name: string;
    /** Why the playlist was not created. */
    problem?: string;
    /** Entries that did not end up in the playlist. */
    unmatched: Array<string>;
}

export interface PlaylistsResult {
    created: number;
    skipped: number;
    unmatched: number;
    outcomes: Array<PlaylistOutcome>;
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** "Import písní": validation report of the chosen files and saving of the selected ones. */
@Component({
    selector: 'app-import-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './import-dialog.html',
    styleUrl: './import-dialog.css',
    host: {'(keydown.escape)': 'close()'},
})
export class ImportDialog {
    protected readonly t = t;
    private readonly library = inject(Library);
    private readonly pending = inject(PendingTasks);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    public readonly files = input.required<Array<File>>();
    public readonly closed = output<void>();

    protected readonly phase = signal<Phase>('reading');
    protected readonly progress = signal({done: 0, total: 0});
    protected readonly items = signal<Array<ImportItem>>([]);
    protected readonly selected = signal<ReadonlySet<number>>(new Set());
    protected readonly filter = signal<ImportFilter>('all');
    protected readonly result = signal<ImportResult | null>(null);

    protected readonly playlists = signal<Array<ParsedPlaylist>>([]);
    protected readonly selectedPlaylists = signal<ReadonlySet<number>>(new Set());
    protected readonly expanded = signal<ReadonlySet<number>>(new Set());
    protected readonly playlistsResult = signal<PlaylistsResult | null>(null);
    /** Message key of what is being saved right now. */
    protected readonly stage = signal<MessageKey>('stageSaving');
    protected readonly statusKeys = StatusKeys;
    protected readonly itemKeys = ItemKeys;
    private readonly names = signal<ReadonlyMap<number, string>>(new Map());
    /** Entry choices keyed `playlistId:entryIndex`: a song key, or null for "skip". */
    private readonly choices = signal<ReadonlyMap<string, string | null>>(new Map());

    /** Songs a playlist entry can resolve to: the library plus the files selected for import. */
    private readonly pool = computed<Array<MatchCandidate>>(() => {
        const out: Array<MatchCandidate> = this.library.songs().map((s) => ({key: `lib:${s.id}`, title: s.title}));
        const selected = this.selected();
        for (const item of this.items()) {
            if (!(item.selectable && selected.has(item.id))) {
                continue;
            }
            const ext = extensionOf(item.fileName);
            out.push({
                key: `imp:${item.id}`,
                title: item.title,
                fileBase: ext ? item.fileName.slice(0, -ext.length) : item.fileName,
            });
        }
        return out;
    });
    protected readonly poolTitles = computed(() =>
        this.pool()
            .map((c) => ({key: c.key, title: c.title}))
            .sort((a, b) => a.title.localeCompare(b.title, 'cs')),
    );
    private readonly titleByKey = computed(() => new Map(this.pool().map((c) => [c.key, c.title] as const)));
    private readonly matches = computed(() => {
        const pool = this.pool();
        return new Map(
            this.playlists()
                .filter((p) => !p.error)
                .map((p) => [p.id, matchEntries(p.entries, pool)] as const),
        );
    });
    protected readonly playlistRows = computed<Array<PlaylistRow>>(() => {
        const matches = this.matches();
        const choices = this.choices();
        const titles = this.titleByKey();
        const names = this.names();
        const existing = new Set(this.library.playlists().map((p) => nameKey(p.name)));
        return this.playlists().map((playlist) => {
            const name = names.get(playlist.id) ?? playlist.name;
            const entries = resolveEntries(
                matches.get(playlist.id) ?? [],
                (i) => choices.get(`${playlist.id}:${i}`),
                (key) => titles.has(key),
            );
            return {
                playlist,
                name,
                exists: existing.has(nameKey(name)),
                entries,
                counts: countResolved(entries),
            };
        });
    });
    protected readonly selectedPlaylistCount = computed(
        () => this.playlistRows().filter((r) => this.selectedPlaylists().has(r.playlist.id)).length,
    );
    protected readonly onlyPlaylists = computed(() => this.items().length === 0 && this.playlists().length > 0);

    protected readonly counts = computed(() => countByStatus(this.items()));
    protected readonly shown = computed(() => {
        const filter = this.filter();
        return filter === 'all' ? this.items() : this.items().filter((i) => i.status === filter);
    });
    protected readonly filters = computed(() => {
        const c = this.counts();
        return [
            {id: 'all' as const, label: t('all'), count: c.total},
            {id: 'ok' as const, label: t('ok'), count: c.ok},
            {id: 'warning' as const, label: t('warning'), count: c.warning},
            {id: 'error' as const, label: t('errors'), count: c.error},
        ];
    });
    protected readonly selectedCount = computed(() => this.selected().size);

    public constructor() {
        effect(() => {
            const files = this.files();
            untracked(() => {
                this.pending.run(() => this.load(files));
            });
        });
    }

    private async load(files: Array<File>): Promise<void> {
        this.phase.set('reading');
        this.progress.set({done: 0, total: files.length});
        const raw = await readFiles(files, (done, total) => this.progress.set({done, total}));
        const items = validateImport(
            raw.filter((f) => !isPlaylistFileName(f.fileName)),
            this.library.songs().map((s) => s.title),
        );
        this.items.set(items);
        this.selected.set(new Set(items.filter((i) => i.defaultSelected).map((i) => i.id)));
        this.playlists.set(raw.filter((f) => isPlaylistFileName(f.fileName)).map((f, i) => parsePlaylistFile(i, f)));
        this.names.set(new Map());
        this.choices.set(new Map());
        this.expanded.set(new Set());
        this.selectedPlaylists.set(this.defaultPlaylists());
        this.phase.set('review');
        queueMicrotask(() => this.host.nativeElement.querySelector<HTMLElement>('.modal')?.focus());
    }

    protected toggle(id: number): void {
        this.selected.update((set) => {
            const next = new Set(set);
            if (!next.delete(id)) {
                next.add(id);
            }
            return next;
        });
    }

    /** Playlists worth importing: not the "all songs" list, with some matched entries, not yet existing. */
    private defaultPlaylists(): Set<number> {
        return new Set(
            this.playlistRows()
                .filter((r) => !(r.playlist.error || isAllSongsList(r.name) || r.exists) && r.counts.exact + r.counts.approx > 0)
                .map((r) => r.playlist.id),
        );
    }

    protected togglePlaylist(id: number): void {
        this.selectedPlaylists.update((set) => {
            const next = new Set(set);
            if (!next.delete(id)) {
                next.add(id);
            }
            return next;
        });
    }

    protected toggleExpanded(id: number): void {
        this.expanded.update((set) => {
            const next = new Set(set);
            if (!next.delete(id)) {
                next.add(id);
            }
            return next;
        });
    }

    protected rename(id: number, event: Event): void {
        const value = (event.target as HTMLInputElement).value;
        this.names.update((map) => new Map(map).set(id, value));
    }

    private setChoice(id: number, index: number, choice: string | null): void {
        this.choices.update((map) => new Map(map).set(`${id}:${index}`, choice));
    }

    protected skipEntry(id: number, index: number): void {
        this.setChoice(id, index, null);
    }

    protected acceptSuggestion(id: number, index: number, key: string): void {
        this.setChoice(id, index, key);
    }

    /** Type-ahead pick: the typed text must be a title of the library or of a selected song. */
    protected pickSong(id: number, index: number, event: Event): void {
        const input = event.target as HTMLInputElement;
        const wanted = normalizeName(input.value);
        const found = wanted ? this.poolTitles().find((c) => normalizeName(c.title) === wanted) : null;
        if (found) {
            this.setChoice(id, index, found.key);
        }
        input.value = '';
    }

    protected titleOf(key: string | undefined): string {
        return (key && this.titleByKey().get(key)) || '';
    }

    protected titlesOf(match: EntryMatch): string {
        return (match.tied ?? []).map((k) => this.titleOf(k)).join(' · ');
    }

    protected readonly maxName = MaxPlaylistName;

    protected selectSuitable(): void {
        this.selected.set(
            new Set(
                this.items()
                    .filter((i) => i.defaultSelected)
                    .map((i) => i.id),
            ),
        );
        this.selectedPlaylists.set(this.defaultPlaylists());
    }

    protected clearSelection(): void {
        this.selected.set(new Set());
        this.selectedPlaylists.set(new Set());
    }

    protected save(): void {
        this.pending.run(() => this.doSave());
    }

    private async doSave(): Promise<void> {
        try {
            await this.saveSelected();
        } catch (error) {
            // Never leave the dialog without an outcome.
            const message = error instanceof Error && error.message ? error.message : t('saveFailed');
            this.result.update((r) => r ?? {imported: 0, skipped: 0, queued: 0, failures: [], lastId: undefined, ids: []});
            this.result.update((r) => r && {...r, failures: [...r.failures, {fileName: '', message}]});
        }
        this.phase.set('done');
    }

    private async saveSelected(): Promise<void> {
        const chosen = this.items().filter((i) => this.selected().has(i.id) && i.selectable);
        // Snapshot before saving: the stored songs change the pool the matches are computed from.
        const rows = this.playlistRows().filter((r) => this.selectedPlaylists().has(r.playlist.id) && !r.playlist.error);
        if (!(chosen.length || rows.length)) {
            return;
        }
        this.phase.set('saving');
        const importedIds = new Map<number, string>();
        if (chosen.length) {
            this.stage.set('stageSavingSongs');
            this.progress.set({done: 0, total: chosen.length});
            const result = await this.library.importSongs(
                chosen.map((i) => ({fileName: i.fileName, title: i.title, source: i.source})),
                (done, total) => this.progress.set({done, total}),
            );
            chosen.forEach((item, i) => {
                const id = result.ids[i];
                if (id) {
                    importedIds.set(item.id, id);
                }
            });
            if (result.imported === 1 && chosen.length === 1 && result.lastId) {
                this.library.select(result.lastId);
            }
            this.result.set(result);
            if (result.imported + result.queued > 0) {
                this.library.showAll();
            }
        }
        if (rows.length) {
            this.stage.set('stageCreatingPlaylists');
            this.progress.set({done: 0, total: rows.length});
            this.playlistsResult.set(await this.createPlaylists(rows, importedIds));
        }
    }

    private async createPlaylists(rows: Array<PlaylistRow>, importedIds: ReadonlyMap<number, string>): Promise<PlaylistsResult> {
        const out: PlaylistsResult = {created: 0, skipped: 0, unmatched: 0, outcomes: []};
        for (const row of rows) {
            const songIds: Array<string> = [];
            const unmatched: Array<string> = [];
            for (const entry of row.entries) {
                const id = this.storedId(entry.key, importedIds);
                if (!id) {
                    unmatched.push(entry.entry);
                } else if (!songIds.includes(id)) {
                    songIds.push(id);
                }
            }
            const name = row.name.trim().slice(0, MaxPlaylistName);
            const outcome: PlaylistOutcome = {name: name || row.playlist.fileName, unmatched};
            if (!name) {
                outcome.problem = t('playlistNameEmpty');
            } else if (!songIds.length) {
                outcome.problem = t('playlistNoSongs');
            } else {
                try {
                    const id = await this.library.createPlaylistWithSongs(name, songIds);
                    if (!id) {
                        outcome.problem = t('playlistSaveFailed');
                    }
                } catch (error) {
                    outcome.problem = error instanceof Error && error.message ? error.message : t('saveFailed');
                }
            }
            if (outcome.problem) {
                out.skipped++;
            } else {
                out.created++;
                out.unmatched += unmatched.length;
            }
            out.outcomes.push(outcome);
            this.progress.update((p) => ({...p, done: p.done + 1}));
        }
        return out;
    }

    /** Song id in the target library for a pool key (`lib:<id>` or `imp:<item id>`). */
    private storedId(key: string | undefined, importedIds: ReadonlyMap<number, string>): string | undefined {
        if (!key) {
            return undefined;
        }
        if (key.startsWith('lib:')) {
            return key.slice(4);
        }
        return importedIds.get(Number(key.slice(4)));
    }

    /** Not available while saving, so a running import is never orphaned. */
    protected close(): void {
        if (this.phase() !== 'saving') {
            this.closed.emit();
        }
    }
}
