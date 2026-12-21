import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  PendingTasks,
  signal,
  untracked,
} from '@angular/core';
import { readFiles } from './import-reader';
import { countByStatus, ImportItem, ImportStatus, validateImport } from './import-validation';
import { ImportResult, Library } from './library';

export type ImportFilter = 'all' | ImportStatus;
type Phase = 'reading' | 'review' | 'saving' | 'done';

/** "Import písní": validation report of the chosen files and saving of the selected ones. */
@Component({
  selector: 'app-import-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './import-dialog.html',
  styleUrl: './import-dialog.css',
  host: { '(keydown.escape)': 'close()' },
})
export class ImportDialog {
  private readonly library = inject(Library);
  private readonly pending = inject(PendingTasks);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly files = input.required<File[]>();
  readonly closed = output<void>();

  protected readonly phase = signal<Phase>('reading');
  protected readonly progress = signal({ done: 0, total: 0 });
  protected readonly items = signal<ImportItem[]>([]);
  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  protected readonly filter = signal<ImportFilter>('all');
  protected readonly result = signal<ImportResult | null>(null);

  protected readonly counts = computed(() => countByStatus(this.items()));
  protected readonly shown = computed(() => {
    const filter = this.filter();
    return filter === 'all' ? this.items() : this.items().filter((i) => i.status === filter);
  });
  protected readonly filters = computed(() => {
    const c = this.counts();
    return [
      { id: 'all' as const, label: 'Vše', count: c.total },
      { id: 'ok' as const, label: 'V pořádku', count: c.ok },
      { id: 'warning' as const, label: 'Varování', count: c.warning },
      { id: 'error' as const, label: 'Chyby', count: c.error },
    ];
  });
  protected readonly selectedCount = computed(() => this.selected().size);

  constructor() {
    effect(() => {
      const files = this.files();
      untracked(() => void this.pending.run(() => this.load(files)));
    });
  }

  private async load(files: File[]): Promise<void> {
    this.phase.set('reading');
    this.progress.set({ done: 0, total: files.length });
    const raw = await readFiles(files, (done, total) => this.progress.set({ done, total }));
    const items = validateImport(
      raw,
      this.library.songs().map((s) => s.title),
    );
    this.items.set(items);
    this.selected.set(new Set(items.filter((i) => i.defaultSelected).map((i) => i.id)));
    this.phase.set('review');
    queueMicrotask(() => this.host.nativeElement.querySelector<HTMLElement>('.modal')?.focus());
  }

  protected toggle(id: number): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected selectSuitable(): void {
    this.selected.set(
      new Set(
        this.items()
          .filter((i) => i.defaultSelected)
          .map((i) => i.id),
      ),
    );
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
  }

  protected save(): void {
    this.pending.run(() => this.doSave());
  }

  private async doSave(): Promise<void> {
    const chosen = this.items().filter((i) => this.selected().has(i.id) && i.selectable);
    if (!chosen.length) return;
    this.phase.set('saving');
    this.progress.set({ done: 0, total: chosen.length });
    const result = await this.library.importSongs(
      chosen.map((i) => ({ fileName: i.fileName, title: i.title, source: i.source })),
      (done, total) => this.progress.set({ done, total }),
    );
    if (result.imported === 1 && chosen.length === 1 && result.lastId) {
      this.library.select(result.lastId);
    }
    this.result.set(result);
    this.phase.set('done');
  }

  /** Not available while saving, so a running import is never orphaned. */
  protected close(): void {
    if (this.phase() !== 'saving') this.closed.emit();
  }
}
