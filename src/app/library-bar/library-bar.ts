import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {AuthService} from '../auth';
import {t} from '../i18n/i18n';
import {Library} from '../library';
import {syncLabelOf} from '../shared/conflict';
import {Sharing} from '../sharing';

const NewLibrary = '__new';

/** Sidebar header: account, library switcher and the sync state of the shared library. */
@Component({
    selector: 'app-library-bar',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './library-bar.html',
    styleUrl: './library-bar.css',
})
export class LibraryBar {
    protected readonly t = t;
    protected readonly auth = inject(AuthService);
    protected readonly library = inject(Library);
    protected readonly sharing = inject(Sharing);
    protected readonly NEW_LIBRARY = NewLibrary;

    protected readonly activeId = computed(() => this.library.session()?.libraryId ?? '');
    protected readonly syncLabel = computed(() => {
        const session = this.library.session();
        return session ? syncLabelOf(session.sync()) : '';
    });

    /** What the app is waiting for right now (empty when idle); shown with a spinner. */
    protected readonly busyLabel = computed(() => {
        const session = this.library.session();
        if (!this.auth.resolved()) {
            return t('checkingSignIn');
        }
        if (this.sharing.busy()) {
            return t('libraryOperation');
        }
        if (session && !session.loaded()) {
            return t('loadingFromServer');
        }
        if (session?.fromCache()) {
            return t('syncing');
        }
        return session?.sync() === 'saving' ? t('sendingChanges') : '';
    });

    protected select(event: Event): void {
        const select = event.target as HTMLSelectElement;
        const value = select.value;
        if (value === NewLibrary) {
            select.value = this.activeId();
            const name = prompt(t('newLibraryPrompt'));
            if (name?.trim()) {
                this.sharing.createLibrary(name);
            }
            return;
        }
        this.sharing.switchTo(value || null);
    }
}
