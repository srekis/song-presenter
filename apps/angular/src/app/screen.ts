import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** Fullscreen and Screen Wake Lock wrappers exposed as signals. */
@Injectable({ providedIn: 'root' })
export class Screen {
  private readonly document = inject(DOCUMENT);
  private sentinel: WakeLockSentinel | null = null;

  readonly fullscreen = signal(false);
  readonly wakeLockSupported = 'wakeLock' in navigator;
  /** User intent: keep the screen awake while a song is shown. */
  readonly keepAwake = signal(this.wakeLockSupported);

  constructor() {
    const onFullscreen = () => this.fullscreen.set(!!this.document.fullscreenElement);
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') void this.syncWakeLock();
    };
    this.document.addEventListener('fullscreenchange', onFullscreen);
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('fullscreenchange', onFullscreen);
      this.document.removeEventListener('visibilitychange', onVisible);
      void this.sentinel?.release();
    });
    void this.syncWakeLock();
  }

  async toggleFullscreen(): Promise<void> {
    if (this.document.fullscreenElement) await this.document.exitFullscreen();
    else await this.document.documentElement.requestFullscreen();
  }

  async toggleKeepAwake(): Promise<void> {
    this.keepAwake.update((v) => !v);
    await this.syncWakeLock();
  }

  private async syncWakeLock(): Promise<void> {
    if (!this.wakeLockSupported) return;
    try {
      if (this.keepAwake() && !this.sentinel) {
        this.sentinel = await navigator.wakeLock.request('screen');
        this.sentinel.addEventListener('release', () => (this.sentinel = null));
      } else if (!this.keepAwake() && this.sentinel) {
        await this.sentinel.release();
        this.sentinel = null;
      }
    } catch {
      // Wake lock can be refused (e.g. low battery); the app works without it.
    }
  }
}
