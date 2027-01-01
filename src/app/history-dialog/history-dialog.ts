import {ChangeDetectionStrategy, Component, DestroyRef, inject, input, type OnInit, output, signal} from '@angular/core';
import {locale, t} from '../i18n/i18n';
import type {SharedSession} from '../shared/shared-session';
import type {RemoteRevision} from '../shared/shared-store';

/** Revisions of a shared song: preview and restore (a restore is a new save). */
@Component({
    selector: 'app-history-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './history-dialog.html',
})
export class HistoryDialog implements OnInit {
    protected readonly t = t;
    public readonly session = input.required<SharedSession>();
    public readonly songId = input.required<string>();
    public readonly restore = output<string>();
    public readonly closed = output<void>();

    protected readonly revisions = signal<Array<RemoteRevision> | null>(null);
    protected readonly failed = signal(false);
    protected readonly selected = signal<RemoteRevision | null>(null);
    private readonly destroyed = inject(DestroyRef);

    public ngOnInit(): void {
        let alive = true;
        this.destroyed.onDestroy(() => (alive = false));
        this.session()
            .revisions(this.songId())
            .then(
                (list) => {
                    if (!alive) {
                        return;
                    }
                    const sorted = [...list].sort((a, b) => b.version - a.version);
                    this.revisions.set(sorted);
                    this.selected.set(sorted[0] ?? null);
                },
                () => alive && this.failed.set(true),
            );
    }

    protected date(ms: number | null): string {
        return ms === null ? t('justNow') : new Date(ms).toLocaleString(locale());
    }
}
