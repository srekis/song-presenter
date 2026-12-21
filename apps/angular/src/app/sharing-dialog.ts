import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {Library} from './library';
import {Sharing} from './sharing';

/** Management of the active shared library: invites, members, upload of local songs, trash. */
@Component({
    selector: 'app-sharing-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './sharing-dialog.html',
})
export class SharingDialog {
    protected readonly library = inject(Library);
    protected readonly sharing = inject(Sharing);
    protected readonly session = computed(() => this.library.session());

    protected readonly message = signal<string | null>(null);
    protected readonly copied = signal<string | null>(null);
    private readonly unchecked = signal<Set<string>>(new Set());
    protected readonly working = signal(false);

    protected readonly selectedIds = computed(() =>
        this.library
            .localUserSongs()
            .map((s) => s.id)
            .filter((id) => !this.unchecked().has(id)),
    );

    protected isChecked(id: string): boolean {
        return !this.unchecked().has(id);
    }

    protected toggle(id: string): void {
        this.unchecked.update((set) => {
            const next = new Set(set);
            if (!next.delete(id)) {
                next.add(id);
            }
            return next;
        });
    }

    protected toggleAll(): void {
        const all = this.library.localUserSongs().map((s) => s.id);
        this.unchecked.set(this.selectedIds().length === all.length ? new Set(all) : new Set());
    }

    protected async guarded(action: () => Promise<unknown> | undefined): Promise<void> {
        this.message.set(null);
        this.working.set(true);
        try {
            await action();
        } catch {
            this.message.set('Operace se nezdařila. Zkontrolujte připojení a oprávnění.');
        } finally {
            this.working.set(false);
        }
    }

    protected createInvite(): Promise<void> {
        return this.guarded(() => this.session()?.createInvite());
    }

    protected revoke(code: string): Promise<void> {
        return this.guarded(() => this.session()?.revokeInvite(code));
    }

    protected async copy(link: string, code: string): Promise<void> {
        try {
            await navigator.clipboard.writeText(link);
            this.copied.set(code);
        } catch {
            this.message.set('Odkaz se nepodařilo zkopírovat, označte ho a zkopírujte ručně.');
        }
    }

    protected remove(uid: string, name: string): Promise<void> {
        if (!confirm(`Odebrat člena „${name}“ z knihovny?`)) {
            return Promise.resolve();
        }
        return this.guarded(() => this.session()?.removeMember(uid));
    }

    protected async leave(): Promise<void> {
        if (!confirm('Opustit tuto knihovnu? Přístup získáte zpět jen novou pozvánkou.')) {
            return;
        }
        await this.sharing.leave();
        if (!this.library.session()) {
            this.close();
        }
    }

    protected async upload(): Promise<void> {
        this.message.set(null);
        const result = await this.sharing.uploadLocalSongs(this.selectedIds());
        if (result) {
            this.message.set(`Nahráno ${result.uploaded}, přeskočeno ${result.skipped} (už ve sdílené knihovně).`);
        }
    }

    protected close(): void {
        this.sharing.sharingOpen.set(false);
    }
}
