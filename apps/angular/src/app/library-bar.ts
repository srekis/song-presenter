import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AuthService } from './auth';
import { Library } from './library';
import { SYNC_LABELS } from './shared/conflict';
import { Sharing } from './sharing';

const NEW_LIBRARY = '__new';

/** Sidebar header: account, library switcher and the sync state of the shared library. */
@Component({
  selector: 'app-library-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './library-bar.html',
  styleUrl: './library-bar.css',
})
export class LibraryBar {
  protected readonly auth = inject(AuthService);
  protected readonly library = inject(Library);
  protected readonly sharing = inject(Sharing);
  protected readonly NEW_LIBRARY = NEW_LIBRARY;

  protected readonly activeId = computed(() => this.library.session()?.libraryId ?? '');
  protected readonly syncLabel = computed(() => {
    const session = this.library.session();
    return session ? SYNC_LABELS[session.sync()] : '';
  });

  protected select(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    if (value === NEW_LIBRARY) {
      select.value = this.activeId();
      const name = prompt('Název nové sdílené knihovny');
      if (name?.trim()) void this.sharing.createLibrary(name);
      return;
    }
    this.sharing.switchTo(value || null);
  }
}
