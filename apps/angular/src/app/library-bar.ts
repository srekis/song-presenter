import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {AuthService} from './auth';
import {Library} from './library';
import {SyncLabels} from './shared/conflict';
import {Sharing} from './sharing';

const NewLibrary = '__new';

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
    protected readonly NEW_LIBRARY = NewLibrary;

    protected readonly activeId = computed(() => this.library.session()?.libraryId ?? '');
    protected readonly syncLabel = computed(() => {
        const session = this.library.session();
        return session ? SyncLabels[session.sync()] : '';
    });

    /** What the app is waiting for right now (empty when idle); shown with a spinner. */
    protected readonly busyLabel = computed(() => {
        const session = this.library.session();
        if (!this.auth.resolved()) {
            return 'Ověřuji přihlášení…';
        }
        if (this.sharing.busy()) {
            return 'Probíhá operace se sdílenou knihovnou…';
        }
        if (session && !session.loaded()) {
            return 'Načítám písně ze serveru…';
        }
        if (session?.fromCache()) {
            return 'Synchronizuji se serverem…';
        }
        return session?.sync() === 'saving' ? 'Odesílám změny na server…' : '';
    });

    protected select(event: Event): void {
        const select = event.target as HTMLSelectElement;
        const value = select.value;
        if (value === NewLibrary) {
            select.value = this.activeId();
            const name = prompt('Název nové sdílené knihovny');
            if (name?.trim()) {
                this.sharing.createLibrary(name);
            }
            return;
        }
        this.sharing.switchTo(value || null);
    }
}
