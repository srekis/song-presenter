import { Injectable, InjectionToken, signal } from '@angular/core';
import { fitToPage, type FitResult } from '@song-presenter/core';

export const MIN_FONT_SIZE = 10;
export const MAX_FONT_SIZE = 40;
export const MAX_COLUMNS = 3;
/** A column is never narrower than this many px. */
export const MIN_COLUMN_WIDTH = 260;

/** Everything that needs real layout; replaced by a fake in tests (jsdom has no layout). */
export interface FitEnvironment {
  /** Width of the area the song is laid out in, in px. */
  availableWidth(stage: HTMLElement): number;
  /** True when `content` (already styled with the tried font size and columns) fits `stage` without scrolling. */
  fits(content: HTMLElement, stage: HTMLElement): boolean;
}

export const domFitEnvironment: FitEnvironment = {
  availableWidth: (stage) => stage.clientWidth,
  fits: (content, stage) =>
    content.scrollHeight <= stage.clientHeight && content.scrollWidth <= content.clientWidth,
};

export const FIT_ENVIRONMENT = new InjectionToken<FitEnvironment>('FIT_ENVIRONMENT', {
  providedIn: 'root',
  factory: () => domFitEnvironment,
});

/**
 * Finds the largest font size / column count at which the song fits the stage. The tried values are
 * applied straight to `content` (synchronously, so nothing is painted in between) and the winning
 * ones are left on it; the caller then commits the same values to its bindings.
 */
export function runFit(stage: HTMLElement, content: HTMLElement, env: FitEnvironment): FitResult {
  const maxColumns = Math.min(
    MAX_COLUMNS,
    Math.max(1, Math.floor(env.availableWidth(stage) / MIN_COLUMN_WIDTH)),
  );
  const previousOverflow = stage.style.overflow;
  stage.style.overflow = 'hidden'; // a scrollbar would steal width while measuring
  const apply = (fontSize: number, columns: number) => {
    content.style.fontSize = `${fontSize}px`;
    content.style.columnCount = String(columns);
  };
  try {
    const result = fitToPage(
      (fontSize, columns) => {
        apply(fontSize, columns);
        return env.fits(content, stage);
      },
      { minFontSize: MIN_FONT_SIZE, maxFontSize: MAX_FONT_SIZE, maxColumns, step: 1 },
    );
    apply(result.fontSize, result.columns);
    return result;
  } finally {
    stage.style.overflow = previousOverflow;
  }
}

/** Calls `callback` at most once per animation frame while `element` is resized; returns a stop function. */
export function observeResize(element: Element, callback: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  let frame = 0;
  const observer = new ResizeObserver(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      callback();
    });
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
  };
}

const STORAGE_KEY = 'song-presenter.fitToPage';

/** The persisted "fit to page" switch (on by default). */
@Injectable({ providedIn: 'root' })
export class FitPreference {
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
      return localStorage.getItem(STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  }
}
