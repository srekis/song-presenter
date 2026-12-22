# ADR 0006: Parallel bulk PDF export

## Status
Accepted

## Context
Bulk export of selected songs into one PDF originally used the DOM print page plus `html2canvas` on the main thread. Measurement on 10 and 20 songs showed ~1.2–1.4 s per page, with `html2canvas` accounting for ~95 % of the time (linear scaling). Web Workers have no DOM, so the existing `html2canvas` renderer cannot be parallelized as-is.

## Decision
Render bulk PDF pages with a DOM-free canvas renderer (`apps/angular/src/app/song-pdf-render.ts`) using `OffscreenCanvas` (falling back to an HTML canvas when unavailable), and distribute songs across a pool of up to 5 module Web Workers (`pdf-render.worker.ts`, `pdf-export-parallel.ts`) bounded by `navigator.hardwareConcurrency`. Each worker renders its contiguous chunk of songs into JPEG page images and reports per-page progress; the main thread assembles the images into a single PDF with `jsPDF` in the original song order.

If workers or `OffscreenCanvas` are unavailable, or a worker fails, export falls back to sequential canvas rendering on the main thread. The single-song export in `SongView` keeps the original DOM/`html2canvas` path.

## Consequences
- Rendering runs in parallel threads instead of blocking the UI, with aggregate progress and spinner in the sidebar.
- The canvas renderer approximates the DOM print layout (chords above syllables, sections, multi-column fit, word wrapping) rather than reusing it, so visual fidelity must be checked when print styling changes.
- No extra PDF dependency is needed: workers return page images and `jsPDF` creates the final PDF.
