import {ChangeDetectionStrategy, Component, computed, input, output, signal} from '@angular/core';
import {t} from '../i18n/i18n';
import {diffLines} from '../shared/line-diff';
import type {SharedSession} from '../shared/shared-session';

/** Shown when a shared song was changed remotely while the user edited it. */
@Component({
    selector: 'app-conflict-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './conflict-dialog.html',
})
export class ConflictDialog {
    protected readonly t = t;
    public readonly session = input.required<SharedSession>();
    /** Emitted after "keep mine" or "take theirs" so the editor can close. */
    public readonly resolved = output<void>();

    protected readonly comparing = signal(false);
    protected readonly conflict = computed(() => this.session().conflict());
    protected readonly diff = computed(() => {
        const c = this.conflict();
        return c ? diffLines(c.theirs.source, c.mine) : [];
    });
    protected readonly author = computed(() => {
        const c = this.conflict();
        return c ? this.session().memberName(c.theirs.updatedBy) : '';
    });

    protected prefix(type: 'same' | 'add' | 'del'): string {
        if (type === 'add') {
            return '+ ';
        }
        return type === 'del' ? '- ' : '  ';
    }

    protected keepMine(): void {
        this.comparing.set(false);
        this.session().keepMine();
        this.resolved.emit();
    }

    protected takeTheirs(): void {
        this.comparing.set(false);
        this.session().takeTheirs();
        this.resolved.emit();
    }

    protected later(): void {
        this.comparing.set(false);
        this.session().dismissConflict();
    }
}
