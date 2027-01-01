import {fitToPage, parseSpt, transposeSong} from '@song-presenter/core';
import {t} from './i18n/i18n';
import {linkify} from './linkify';
import type {SongEntry} from './models';
import {supportsOffscreenCanvas} from './song-pdf-render';
import {exportFileName} from './song-utils';
import {buildZip} from './zip';

const MinFontSize = 10;
const MaxFontSize = 40;
const MaxColumns = 3;
const MinColumnWidth = 260;
const PrintWidthMm = 190;
const PrintHeightMm = 255;
const MmToPx = 96 / 25.4;
const RenderScale = 2;

function yieldToMain(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface PdfLibs {
    jsPDF: new (options: {
        orientation: 'portrait';
        unit: 'mm';
        format: 'a4';
    }) => {
        addPage(): void;
        addImage(
            imageData: string,
            format: string,
            x: number,
            y: number,
            w: number,
            h: number,
            alias?: undefined,
            compression?: 'FAST',
        ): void;
        save(filename: string): void;
    };
    html2canvas?: (element: HTMLElement, options: object) => Promise<HTMLCanvasElement>;
}

export function loadPdfLibs(): Promise<PdfLibs> {
    return Promise.all([import('jspdf').then((m) => m.jsPDF), import('html2canvas').then((m) => m.default)]).then(
        ([jsPDF, html2canvas]) => ({jsPDF, html2canvas}),
    );
}

export function loadJsPdf(): Promise<PdfLibs['jsPDF']> {
    return import('jspdf').then((m) => m.jsPDF);
}

export function downloadBlob(name: string, blob: Blob): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
}

function uniqueName(name: string, used: Set<string>): string {
    if (!used.has(name.toLowerCase())) {
        used.add(name.toLowerCase());
        return name;
    }
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let n = 2;
    while (used.has(`${base}-${n}${ext}`.toLowerCase())) {
        n++;
    }
    const result = `${base}-${n}${ext}`;
    used.add(result.toLowerCase());
    return result;
}

function dateStamp(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function bulkBaseName(count: number): string {
    return `${t('fileNameSongs')}-${count}-${dateStamp()}`;
}

export function exportSongsAsZip(songs: Array<SongEntry>): void {
    const used = new Set<string>();
    const files = songs.map((song) => ({
        name: uniqueName(exportFileName(song.title), used),
        data: song.source,
    }));
    downloadBlob(`${bulkBaseName(songs.length)}.zip`, new Blob([buildZip(files) as BlobPart], {type: 'application/zip'}));
}

export function exportSongAsSpt(song: SongEntry): void {
    downloadBlob(exportFileName(song.title), new Blob([song.source], {type: 'text/plain;charset=utf-8'}));
}

export function exportSongsAsSpt(songs: Array<SongEntry>): void {
    if (songs.length === 1) {
        exportSongAsSpt(songs[0] as SongEntry);
        return;
    }
    const content = songs.map((song) => song.source.trimEnd()).join('\n\n');
    downloadBlob(`${bulkBaseName(songs.length)}.spt`, new Blob([`${content}\n`], {type: 'text/plain;charset=utf-8'}));
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration>, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    Object.assign(node.style, style);
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}

/** Renders song lyrics into a plain DOM element (no Angular), mirroring SongLines. */
function renderLyrics(song: SongEntry, uppercase: boolean): HTMLElement {
    const parsed = transposeSong(parseSpt(song.source, song.title), 0);
    const root = el('div', {
        display: 'block',
        lineHeight: '1.25',
        columnGap: '2rem',
        padding: '0',
        margin: '0',
        height: 'auto',
        maxHeight: 'none',
        overflow: 'visible',
    });
    const sections: Array<{heading: string | null; lines: Array<Array<{chord: string | undefined; text: string}>>}> = [];
    for (const line of parsed.lines) {
        if (line.kind === 'comment') {
            sections.push({heading: line.text, lines: []});
        } else if (line.kind === 'lyrics') {
            if (!sections.length) {
                sections.push({heading: null, lines: []});
            }
            sections[sections.length - 1]?.lines.push(line.segments.map((seg) => ({chord: seg.chord, text: seg.text})));
        } else if ((line.name === 'link' || line.name === 'url' || line.name === 'youtube') && line.value) {
            if (!sections.length) {
                sections.push({heading: null, lines: []});
            }
            sections[sections.length - 1]?.lines.push([{chord: '', text: line.value}]);
        }
    }
    for (const section of sections) {
        const block = el('section', {breakInside: 'avoid'});
        if (section.heading !== null) {
            block.appendChild(
                el(
                    'h3',
                    {
                        margin: '1em 0 0.3em',
                        fontSize: '0.8em',
                        fontWeight: '700',
                        letterSpacing: '0.05em',
                        textTransform: 'uppercase',
                        color: '#6a6f85',
                    },
                    section.heading,
                ),
            );
        }
        for (const line of section.lines) {
            const lineEl = el('div', {marginBottom: '0.35em'});
            const segments = line.length ? line : [{chord: '', text: '\u00a0'}];
            for (const segment of segments) {
                const seg = el('span', {display: 'inline-flex', flexDirection: 'column', verticalAlign: 'bottom'});
                seg.appendChild(
                    el(
                        'span',
                        {
                            minHeight: '1.25em',
                            paddingRight: '0.4em',
                            fontWeight: '700',
                            fontSize: '0.85em',
                            color: '#b4231a',
                        },
                        segment.chord,
                    ),
                );
                const text = el('span', {whiteSpace: 'pre-wrap', textTransform: uppercase ? 'uppercase' : 'none'});
                for (const part of linkify(segment.text)) {
                    if (part.href) {
                        const a = el('a', {color: '#1e3a8a', textDecoration: 'underline', textTransform: 'none'}, part.text);
                        a.href = part.href;
                        text.appendChild(a);
                    } else {
                        text.appendChild(document.createTextNode(part.text));
                    }
                }
                seg.appendChild(text);
                lineEl.appendChild(seg);
            }
            block.appendChild(lineEl);
        }
        root.appendChild(block);
    }
    return root;
}

function buildPrintPage(song: SongEntry, uppercase: boolean): {page: HTMLElement; cleanup: () => void} {
    const widthPx = Math.round(PrintWidthMm * MmToPx);
    const heightPx = Math.round(PrintHeightMm * MmToPx);
    const page = el('div', {
        position: 'fixed',
        left: '-10000px',
        top: '0',
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        padding: '0',
        margin: '0',
        overflow: 'hidden',
        background: '#ffffff',
        color: '#1b1d27',
        fontFamily: 'system-ui, sans-serif',
    });

    const heading = el('div', {borderBottom: '1px solid #000', padding: '0 0 10px', margin: '0 0 10px'});
    heading.appendChild(el('h2', {margin: '0', fontSize: '18px', lineHeight: '1.2', color: '#1e3a8a'}, song.title));
    if (song.subtitle) {
        heading.appendChild(el('p', {margin: '2px 0 0', fontSize: '13px', color: '#555555'}, song.subtitle));
    }
    page.appendChild(heading);

    const lyrics = renderLyrics(song, uppercase);
    page.appendChild(lyrics);
    document.body.appendChild(page);

    const maxColumns = Math.min(MaxColumns, Math.max(1, Math.floor(widthPx / MinColumnWidth)));
    const result = fitToPage(
        (fontSize, columns) => {
            lyrics.style.fontSize = `${fontSize}px`;
            lyrics.style.columnCount = String(columns);
            return page.scrollHeight <= heightPx + 2 && page.scrollWidth <= widthPx + 2;
        },
        {minFontSize: MinFontSize, maxFontSize: MaxFontSize, maxColumns, step: 0.5},
    );
    lyrics.style.fontSize = `${result.fontSize}px`;
    lyrics.style.columnCount = String(result.columns);
    lyrics.style.overflow = 'hidden';

    return {page, cleanup: () => page.remove()};
}

async function renderImages(
    songs: Array<SongEntry>,
    uppercase: boolean,
    onProgress?: (done: number, total: number) => void,
): Promise<Array<string>> {
    // Try parallel worker rendering first (DOM-free OffscreenCanvas). Fall back to main-thread rendering.
    const canUseWorkers = typeof Worker !== 'undefined' && supportsOffscreenCanvas();
    if (canUseWorkers && songs.length > 1) {
        try {
            const {renderPagesInParallel} = await import('./pdf-export-parallel');
            return await renderPagesInParallel(songs, uppercase, RenderScale, onProgress);
        } catch {
            // Fall back to main-thread rendering when workers are unavailable or fail.
        }
    }
    const {renderPagesSequentially} = await import('./pdf-export-parallel');
    return renderPagesSequentially(songs, uppercase, RenderScale, onProgress);
}

export async function exportSongsAsPdf(
    songs: Array<SongEntry>,
    uppercase: boolean,
    libs?: PdfLibs,
    onProgress?: (done: number, total: number) => void,
): Promise<void> {
    // Test hook: keep old DOM+html2canvas path when custom libs are injected (used by existing tests).
    if (libs?.html2canvas) {
        const {jsPDF, html2canvas} = libs as Required<PdfLibs>;
        const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
        const widthPx = Math.round(PrintWidthMm * MmToPx);
        const heightPx = Math.round(PrintHeightMm * MmToPx);
        for (let i = 0; i < songs.length; i++) {
            const song = songs[i] as SongEntry;
            if (i > 0) {
                doc.addPage();
            }
            const {page, cleanup} = buildPrintPage(song, uppercase);
            try {
                const canvas = await html2canvas(page, {
                    scale: RenderScale,
                    backgroundColor: '#ffffff',
                    width: widthPx,
                    height: heightPx,
                    windowWidth: widthPx,
                    windowHeight: heightPx,
                });
                const img = canvas.toDataURL('image/jpeg', 0.92);
                doc.addImage(img, 'JPEG', 10, 10, PrintWidthMm, PrintHeightMm, undefined, 'FAST');
            } finally {
                cleanup();
            }
            onProgress?.(i + 1, songs.length);
            await yieldToMain();
        }
        const name =
            songs.length === 1
                ? exportFileName((songs[0] as SongEntry).title).replace(/\.spt$/i, '.pdf')
                : `${bulkBaseName(songs.length)}.pdf`;
        doc.save(name);
        return;
    }

    const jsPDF = libs?.jsPDF ?? (await loadJsPdf());
    const images = await renderImages(songs, uppercase, onProgress);

    const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
    for (let i = 0; i < images.length; i++) {
        if (i > 0) {
            doc.addPage();
        }
        doc.addImage(images[i] as string, 'JPEG', 10, 10, PrintWidthMm, PrintHeightMm, undefined, 'FAST');
    }
    const name =
        songs.length === 1 ? exportFileName((songs[0] as SongEntry).title).replace(/\.spt$/i, '.pdf') : `${bulkBaseName(songs.length)}.pdf`;
    doc.save(name);
}

export function printSongs(songs: Array<SongEntry>, uppercase: boolean): void {
    const win = window.open('', '_blank');
    if (!win) {
        return;
    }
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const renderSong = (song: SongEntry): string => {
        const parsed = transposeSong(parseSpt(song.source, song.title), 0);
        const sections: Array<{heading: string | null; lines: Array<Array<{chord: string | undefined; text: string}>>}> = [];
        for (const line of parsed.lines) {
            if (line.kind === 'comment') {
                sections.push({heading: line.text, lines: []});
            } else if (line.kind === 'lyrics') {
                if (!sections.length) {
                    sections.push({heading: null, lines: []});
                }
                sections[sections.length - 1]?.lines.push(line.segments.map((seg) => ({chord: seg.chord, text: seg.text})));
            } else if ((line.name === 'link' || line.name === 'url' || line.name === 'youtube') && line.value) {
                if (!sections.length) {
                    sections.push({heading: null, lines: []});
                }
                sections[sections.length - 1]?.lines.push([{chord: '', text: line.value}]);
            }
        }
        const body = sections
            .map((section) => {
                const heading = section.heading !== null ? `<h3 class="section">${esc(section.heading)}</h3>` : '';
                const lines = section.lines
                    .map((line) => {
                        const segs = (line.length ? line : [{chord: '', text: '\u00a0'}])
                            .map((seg) => {
                                const parts = linkify(seg.text)
                                    .map((p) => (p.href ? `<a href="${esc(p.href)}">${esc(p.text)}</a>` : esc(p.text)))
                                    .join('');
                                return `<span class="segment"><span class="chord">${esc(seg.chord ?? '')}</span><span class="text">${parts}</span></span>`;
                            })
                            .join('');
                        return `<div class="line">${segs}</div>`;
                    })
                    .join('');
                return `<section class="block">${heading}${lines}</section>`;
            })
            .join('');
        const subtitle = song.subtitle ? `<p class="subtitle">${esc(song.subtitle)}</p>` : '';
        return `<article class="song"><div class="heading"><h2>${esc(song.title)}</h2>${subtitle}</div><div class="lyrics${uppercase ? ' uppercase' : ''}">${body}</div></article>`;
    };
    const title = songs.length === 1 ? (songs[0] as SongEntry).title : bulkBaseName(songs.length);
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page{size:A4 portrait;margin:10mm}
body{margin:0;color:#1b1d27;font-family:system-ui,sans-serif}
.song{break-after:page;page-break-after:always}
.song:last-child{break-after:auto;page-break-after:auto}
.heading{padding:0 0 4mm;margin:0 0 4mm;border-bottom:1px solid #000}
h2{margin:0;font-size:18px;line-height:1.2;color:#1e3a8a}
.subtitle{margin:2px 0 0;font-size:13px;color:#555}
.lyrics{line-height:1.25;column-gap:2rem}
.block{break-inside:avoid}
.line{margin-bottom:.35em}
.section{margin:1em 0 .3em;font-size:.8em;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#6a6f85}
.segment{display:inline-flex;flex-direction:column;vertical-align:bottom}
.chord{min-height:1.25em;padding-right:.4em;font-weight:700;font-size:.85em;color:#b4231a}
.text{white-space:pre-wrap}
.text a{color:#1e3a8a;text-decoration:underline;text-transform:none}
.uppercase .text{text-transform:uppercase}
</style></head><body>${songs.map(renderSong).join('')}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => {
        win.print();
    }, 250);
}
