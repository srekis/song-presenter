import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    output,
    signal,
    viewChild,
} from '@angular/core';
import {t} from '../i18n/i18n';
import {parsePlaylistLink} from '../shared/playlist-link';
import {Sharing} from '../sharing';

/** Modal for opening a shared playlist from a pasted link (the same flow as opening the link in the browser). */
@Component({
    selector: 'app-open-playlist-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'(keydown.escape)': 'closed.emit()'},
    templateUrl: './open-playlist-dialog.html',
})
export class OpenPlaylistDialog {
    protected readonly t = t;
    private readonly sharing = inject(Sharing);
    private readonly linkInput = viewChild.required<ElementRef<HTMLInputElement>>('linkInput');
    public readonly closed = output<void>();

    protected readonly link = signal('');
    protected readonly invalid = signal(false);
    protected readonly canOpen = computed(() => !!this.link().trim());

    public constructor() {
        afterNextRender(() => this.linkInput().nativeElement.focus());
    }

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
