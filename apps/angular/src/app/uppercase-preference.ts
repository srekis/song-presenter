import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'song-presenter.uppercase';

/** The persisted "show lyrics in capitals" switch (off by default); a display setting only. */
@Injectable({ providedIn: 'root' })
export class UppercasePreference {
  readonly enabled = signal(this.read());

  toggle(): void {
    this.enabled.update((on) => !on);
    try {
      localStorage.setItem(STORAGE_KEY, String(this.enabled()));
    } catch {
      // Storage can be unavailable (private mode); the choice then lasts for the session only.
    }
  }

  private read(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }
}
