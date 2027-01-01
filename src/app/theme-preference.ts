import {Injectable, signal} from '@angular/core';

const StorageKey = 'song-presenter.theme';

export type Theme = 'light' | 'dark';

/** The persisted light/dark choice; until the user picks one the system setting applies. */
@Injectable({providedIn: 'root'})
export class ThemePreference {
    /** The active theme, whether chosen explicitly or taken from the system. */
    public readonly theme = signal<Theme>('light');
    private chosen: Theme | null = this.read();

    public constructor() {
        const query = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
        this.apply(query?.matches ?? false);
        query?.addEventListener?.('change', (event) => {
            if (this.chosen === null) {
                this.apply(event.matches);
            }
        });
    }

    public toggle(): void {
        this.chosen = this.theme() === 'dark' ? 'light' : 'dark';
        try {
            localStorage.setItem(StorageKey, this.chosen);
        } catch {
            // Storage can be unavailable (private mode); the choice then lasts for the session only.
        }
        this.apply(false);
    }

    private apply(systemDark: boolean): void {
        const theme = this.chosen ?? (systemDark ? 'dark' : 'light');
        this.theme.set(theme);
        if (this.chosen === null) {
            document.documentElement.removeAttribute('data-theme');
        } else {
            document.documentElement.dataset['theme'] = this.chosen;
        }
    }

    private read(): Theme | null {
        try {
            const value = localStorage.getItem(StorageKey);
            return value === 'light' || value === 'dark' ? value : null;
        } catch {
            return null;
        }
    }
}
