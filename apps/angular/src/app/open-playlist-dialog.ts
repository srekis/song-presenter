import {ChangeDetectionStrategy, Component, computed, inject, output, signal} from '@angular/core';
import {t} from './i18n/i18n';
import {parsePlaylistLink} from './shared/playlist-link';
import {Sharing} from './sharing';

/** Modal for opening a shared playlist from a pasted link (the same flow as opening the link in the browser). */
@Component({
    selector: 'app-open-playlist-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'(keydown.escape)': 'closed.emit()'},
    template: `
        <div class="modal-backdrop" (click)="backdropClick($event)">
            <form class="modal" role="dialog" aria-modal="true" [attr.aria-label]="t('openPlaylistLink')" (submit)="open($event)">
                <h2>{{ t('openPlaylistLink') }}</h2>
                <input
                    #linkInput
                    type="text"
                    [attr.aria-label]="t('playlistLinkField')"
                    [placeholder]="t('playlistLinkField')"
                    autofocus
                    autocomplete="off"
                    [value]="link()"
                    (input)="link.set(linkInput.value); invalid.set(false)"
                />
                @if (invalid()) {
                    <p class="error" role="alert">{{ t('playlistLinkInvalid') }}</p>
                }
                <div class="actions">
                    <button type="submit" class="primary" [disabled]="!canOpen()">{{ t('open') }}</button>
                    <button type="button" (click)="closed.emit()">{{ t('cancel') }}</button>
                </div>
            </form>
        </div>
    `,
})
export class OpenPlaylistDialog {
    protected readonly t = t;
    private readonly sharing = inject(Sharing);
    public readonly closed = output<void>();

    protected readonly link = signal('');
    protected readonly invalid = signal(false);
    protected readonly canOpen = computed(() => !!this.link().trim());

    protected backdropClick(event: MouseEvent): void {
        if (event.target === event.currentTarget) {
            this.closed.emit();
        }
    }

    protected open(event: Event): void {
        event.preventDefault();
        const ref = parsePlaylistLink(this.link());
        if (!ref) {
            this.invalid.set(true);
            return;
        }
        this.sharing.beginPlaylistLink(ref);
        this.closed.emit();
    }
}
