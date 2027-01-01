import {computed, DestroyRef, Injectable, InjectionToken, inject, signal} from '@angular/core';
import {SwUpdate} from '@angular/service-worker';

/** Full page reload (safer than activateUpdate with lazy-loaded chunks). */
export const UpdateReload = new InjectionToken<() => void>('UpdateReload', {
    providedIn: 'root',
    factory: () => () => location.reload(),
});

/** Watches the Angular Service Worker for a deployed version and offers a reload when it is ready. */
@Injectable({providedIn: 'root'})
export class AppUpdate {
    private readonly sw = inject(SwUpdate);
    private readonly reload = inject(UpdateReload);
    private readonly readyHash = signal<string | null>(null);
    private readonly dismissedHash = signal<string | null>(null);
    private lastVersionHash: string | null = null;

    public readonly available = computed(() => {
        const hash = this.readyHash();
        return hash !== null && this.dismissedHash() !== hash;
    });

    public constructor() {
        if (!this.sw.isEnabled) {
            return;
        }
        this.sw.versionUpdates.subscribe((event) => {
            if (event.type === 'VERSION_READY') {
                this.lastVersionHash = event.latestVersion.hash;
                this.readyHash.set(event.latestVersion.hash);
            }
        });
        this.sw.unrecoverable.subscribe(() => this.reload());
        this.check().catch(() => undefined);

        // iOS PWAs are often suspended; checking when the app returns to the foreground catches new deploys.
        const onVisible = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
                this.check().catch(() => undefined);
            }
        };
        document.addEventListener('visibilitychange', onVisible);
        inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', onVisible));
    }

    public async check(): Promise<void> {
        if (!this.sw.isEnabled) {
            return;
        }
        try {
            if (await this.sw.checkForUpdate()) {
                this.readyHash.set(this.lastVersionHash ?? 'ready');
            }
        } catch {
            // Offline or the service worker could not be reached; the current version keeps working.
        }
    }

    public apply(): void {
        this.reload();
    }

    public dismiss(): void {
        this.dismissedHash.set(this.readyHash());
    }
}
