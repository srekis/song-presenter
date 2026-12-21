import {Injectable, signal} from '@angular/core';

const StorageKey = 'song-presenter.uppercase';

/** The persisted "show lyrics in capitals" switch (off by default); a display setting only. */
@Injectable({providedIn: 'root'})
export class UppercasePreference {
    public readonly enabled = signal(this.read());

    public toggle(): void {
        this.enabled.update((on) => !on);
        try {
            localStorage.setItem(StorageKey, String(this.enabled()));
        } catch {
            // Storage can be unavailable (private mode); the choice then lasts for the session only.
        }
    }

    private read(): boolean {
        try {
            return localStorage.getItem(StorageKey) === 'true';
        } catch {
            return false;
        }
    }
}
