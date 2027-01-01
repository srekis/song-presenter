import {fitToPage, parseSpt, transposeSong} from '@song-presenter/core';
import type {SongEntry} from './models';

export const MinFontSize = 10;
export const MaxFontSize = 40;
export const MaxColumns = 3;
export const MinColumnWidth = 260;
export const PrintWidthMm = 190;
export const PrintHeightMm = 255;
export const MmToPx = 96 / 25.4;

const TitleFontSize = 18;
const SubtitleFontSize = 13;
const HeadingScale = 0.8;
const ChordScale = 0.85;
const LineMarginEm = 0.35;
const SectionMarginTopEm = 1;
const SectionMarginBottomEm = 0.3;
const ColumnGapPx = 32; // 2rem
const HeadingPaddingBottom = 10;
const HeadingMarginBottom = 10;
const TitleLineHeight = 1.2;
const ChordPaddingEm = 0.4;

interface RenderSegment {
    chord: string;
    text: string;
}

interface RenderSection {
    heading: string | null;
    lines: Array<Array<RenderSegment>>;
}

export interface RenderedPage {
    width: number;
    height: number;
    jpegDataUrl: string;
}

function sectionsOf(song: SongEntry): Array<RenderSection> {
    const parsed = transposeSong(parseSpt(song.source, song.title), 0);
    const sections: Array<RenderSection> = [];
    for (const line of parsed.lines) {
        if (line.kind === 'comment') {
            sections.push({heading: line.text, lines: []});
        } else if (line.kind === 'lyrics') {
            if (!sections.length) {
                sections.push({heading: null, lines: []});
            }
            (sections[sections.length - 1] as RenderSection).lines.push(
                line.segments.map((seg) => ({chord: seg.chord ?? '', text: seg.text})),
            );
        } else if ((line.name === 'link' || line.name === 'url' || line.name === 'youtube') && line.value) {
            if (!sections.length) {
                sections.push({heading: null, lines: []});
            }
            (sections[sections.length - 1] as RenderSection).lines.push([{chord: '', text: line.value}]);
        }
    }
    return sections;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function supportsOffscreenCanvas(): boolean {
    return typeof OffscreenCanvas !== 'undefined' && typeof OffscreenCanvas.prototype.convertToBlob === 'function';
}

function makeCanvas(width: number, height: number): {canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx} {
    if (supportsOffscreenCanvas()) {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('2d context unavailable');
        }
        return {canvas, ctx};
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error('2d context unavailable');
    }
    return {canvas, ctx};
}

function font(sizePx: number, weight: 400 | 700 = 400): string {
    return `${weight} ${sizePx}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
}

function measure(ctx: Ctx, text: string, sizePx: number, weight: 400 | 700 = 400): number {
    ctx.font = font(sizePx, weight);
    return ctx.measureText(text).width;
}

interface MeasuredSeg {
    chord: string;
    text: string;
    width: number;
}

interface MeasuredRow {
    kind: 'heading' | 'line';
    heading?: string;
    segments?: Array<MeasuredSeg>;
    height: number;
}

interface MeasuredBlock {
    rows: Array<MeasuredRow>;
    height: number;
}

function segWidth(ctx: Ctx, chord: string, text: string, fontSize: number): number {
    const chordFont = fontSize * ChordScale;
    const chordW = chord ? measure(ctx, chord, chordFont, 700) + fontSize * ChordPaddingEm : 0;
    const textW = measure(ctx, text || '\u00a0', fontSize, 400);
    return Math.max(chordW, textW);
}

function measureLine(ctx: Ctx, segments: Array<RenderSegment>, fontSize: number, uppercase: boolean, colWidth: number): Array<MeasuredRow> {
    const chordFont = fontSize * ChordScale;
    const lineH = chordFont * 1.25 + fontSize * 1.25 + fontSize * LineMarginEm;
    if (segments.length === 0) {
        return [{kind: 'line', segments: [], height: lineH}];
    }
    const rows: Array<Array<MeasuredSeg>> = [[]];
    let rowWidth = 0;

    const pushSeg = (chord: string, text: string): void => {
        const current = rows[rows.length - 1] as Array<MeasuredSeg>;
        let available = colWidth - rowWidth;
        const fullW = segWidth(ctx, chord, text, fontSize);
        if (fullW <= available || text.indexOf(' ') === -1) {
            current.push({chord, text, width: fullW});
            rowWidth += fullW;
            return;
        }
        // Wrap a long text segment by words (chord stays above its first piece).
        const words = text.split(/(\s+)/);
        let piece = '';
        let first = true;
        for (const word of words) {
            if (!(piece || word.trim())) {
                continue;
            }
            const candidate = piece + word;
            if (piece && segWidth(ctx, first ? chord : '', candidate, fontSize) > available) {
                const pieceW = segWidth(ctx, first ? chord : '', piece, fontSize);
                current.push({chord: first ? chord : '', text: piece, width: pieceW});
                rows.push([]);
                rowWidth = 0;
                available = colWidth;
                piece = word.trimStart() ? word : '';
                first = false;
            } else {
                piece = candidate;
            }
        }
        if (piece) {
            const pieceW = segWidth(ctx, first ? chord : '', piece, fontSize);
            (rows[rows.length - 1] as Array<MeasuredSeg>).push({chord: first ? chord : '', text: piece, width: pieceW});
        }
        const last = rows[rows.length - 1] as Array<MeasuredSeg>;
        rowWidth = last.reduce((sum, seg) => sum + seg.width, 0);
    };

    for (const seg of segments) {
        const raw = seg.text || '\u00a0';
        const text = uppercase ? raw.toLocaleUpperCase() : raw;
        const chord = seg.chord;
        if (rowWidth > 0 && rowWidth + segWidth(ctx, chord, text, fontSize) > colWidth + 2) {
            rows.push([]);
            rowWidth = 0;
        }
        pushSeg(chord, text);
    }
    return rows.filter((row) => row.length > 0).map((row) => ({kind: 'line' as const, segments: row, height: lineH}));
}

function measureBlocks(
    ctx: Ctx,
    sections: Array<RenderSection>,
    fontSize: number,
    uppercase: boolean,
    colWidth: number,
): Array<MeasuredBlock> {
    const blocks: Array<MeasuredBlock> = [];
    for (const section of sections) {
        const rows: Array<MeasuredRow> = [];
        let height = 0;
        if (section.heading !== null) {
            const hSize = fontSize * HeadingScale;
            const hHeight = hSize * 1.25 + fontSize * SectionMarginTopEm + fontSize * SectionMarginBottomEm;
            rows.push({kind: 'heading', heading: section.heading, height: hHeight});
            height += hHeight;
        }
        for (const line of section.lines) {
            const measured = measureLine(ctx, line, fontSize, uppercase, colWidth);
            for (const row of measured) {
                rows.push(row);
                height += row.height;
            }
        }
        if (rows.length === 0) {
            const blank = {kind: 'line' as const, segments: [], height: fontSize * 1.25 + fontSize * LineMarginEm};
            rows.push(blank);
            height = blank.height;
        }
        blocks.push({rows, height});
    }
    return blocks;
}

function rowWidth(row: MeasuredRow): number {
    if (row.kind !== 'line' || !row.segments) {
        return 0;
    }
    let w = 0;
    for (const seg of row.segments) {
        w += seg.width;
    }
    return w;
}

interface LayoutOptions {
    ctx: Ctx;
    sections: Array<RenderSection>;
    fontSize: number;
    columns: number;
    contentWidth: number;
    contentHeight: number;
    uppercase: boolean;
}

function fitsLayout(options: LayoutOptions): boolean {
    const {ctx, sections, fontSize, columns, contentWidth, contentHeight, uppercase} = options;
    const gap = columns > 1 ? ColumnGapPx : 0;
    const colWidth = (contentWidth - gap * (columns - 1)) / columns;
    if (colWidth < 40) {
        return false;
    }
    const blocks = measureBlocks(ctx, sections, fontSize, uppercase, colWidth);
    for (const block of blocks) {
        for (const row of block.rows) {
            if (row.kind === 'heading') {
                const hSize = fontSize * HeadingScale;
                if (measure(ctx, row.heading ?? '', hSize, 700) > colWidth + 4) {
                    return false;
                }
            } else if (rowWidth(row) > colWidth + 4) {
                return false;
            }
        }
    }
    const colHeights = new Array<number>(columns).fill(0);
    let col = 0;
    for (const block of blocks) {
        const remaining = contentHeight - (colHeights[col] ?? 0);
        if (block.height > remaining && block.height <= contentHeight && col < columns - 1 && (colHeights[col] ?? 0) > 0) {
            col++;
        }
        for (const row of block.rows) {
            const rem = contentHeight - (colHeights[col] ?? 0);
            if (row.height > rem && col < columns - 1 && (colHeights[col] ?? 0) > 0 && row.height <= contentHeight) {
                col++;
            }
            colHeights[col] = (colHeights[col] ?? 0) + row.height;
        }
    }
    return Math.max(...colHeights) <= contentHeight + 2 && col < columns;
}

function layoutBlocks(options: Omit<LayoutOptions, 'contentHeight'>): {blocks: Array<MeasuredBlock>; colWidth: number} {
    const {ctx, sections, fontSize, columns, contentWidth, uppercase} = options;
    const gap = columns > 1 ? ColumnGapPx : 0;
    const colWidth = (contentWidth - gap * (columns - 1)) / columns;
    const blocks = measureBlocks(ctx, sections, fontSize, uppercase, colWidth);
    return {blocks, colWidth};
}

function drawRow(ctx: Ctx, row: MeasuredRow, x: number, y: number, fontSize: number): void {
    if (row.kind === 'heading') {
        const hSize = fontSize * HeadingScale;
        const top = y + fontSize * SectionMarginTopEm;
        ctx.fillStyle = '#6a6f85';
        ctx.font = font(hSize, 700);
        ctx.textBaseline = 'top';
        ctx.fillText((row.heading ?? '').toLocaleUpperCase(), x, top);
        return;
    }
    const segments = row.segments ?? [];
    const chordFont = fontSize * ChordScale;
    const chordH = chordFont * 1.25;
    let cx = x;
    for (const seg of segments) {
        if (seg.chord) {
            ctx.fillStyle = '#b4231a';
            ctx.font = font(chordFont, 700);
            ctx.textBaseline = 'top';
            ctx.fillText(seg.chord, cx, y);
        }
        ctx.fillStyle = '#1b1d27';
        ctx.font = font(fontSize, 400);
        ctx.textBaseline = 'top';
        ctx.fillText(seg.text, cx, y + chordH);
        cx += seg.width;
    }
}

export async function renderSongPage(song: SongEntry, uppercase: boolean, scale = 2): Promise<RenderedPage> {
    const widthPx = Math.round(PrintWidthMm * MmToPx);
    const heightPx = Math.round(PrintHeightMm * MmToPx);
    const w = Math.round(widthPx * scale);
    const h = Math.round(heightPx * scale);
    const {canvas, ctx} = makeCanvas(w, h);
    ctx.save();
    ctx.scale(scale, scale);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);

    let y = 0;
    ctx.fillStyle = '#1e3a8a';
    ctx.font = font(TitleFontSize, 400);
    ctx.textBaseline = 'top';
    ctx.fillText(song.title, 0, y);
    y += TitleFontSize * TitleLineHeight;
    if (song.subtitle) {
        y += 2;
        ctx.fillStyle = '#555555';
        ctx.font = font(SubtitleFontSize, 400);
        ctx.fillText(song.subtitle, 0, y);
        y += SubtitleFontSize * 1.25;
    }
    y += HeadingPaddingBottom;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(widthPx, y);
    ctx.stroke();
    y += 1 + HeadingMarginBottom;

    const contentTop = y;
    const contentHeight = heightPx - contentTop;
    const contentWidth = widthPx;
    const sections = sectionsOf(song);

    const fit = fitToPage(
        (_fontSize, columns) => fitsLayout({ctx, sections, fontSize: _fontSize, columns, contentWidth, contentHeight, uppercase}),
        {
            minFontSize: MinFontSize,
            maxFontSize: MaxFontSize,
            maxColumns: Math.min(MaxColumns, Math.max(1, Math.floor(contentWidth / MinColumnWidth))),
        },
    );

    const {blocks, colWidth} = layoutBlocks({ctx, sections, fontSize: fit.fontSize, columns: fit.columns, contentWidth, uppercase});
    const gap = fit.columns > 1 ? ColumnGapPx : 0;
    const colHeights = new Array<number>(fit.columns).fill(0);
    let col = 0;

    const placeRow = (row: MeasuredRow): {x: number; y: number} => {
        const rem = contentHeight - (colHeights[col] ?? 0);
        if (row.height > rem && col < fit.columns - 1 && (colHeights[col] ?? 0) > 0 && row.height <= contentHeight) {
            col++;
        }
        const px = col * (colWidth + gap);
        const ly = contentTop + (colHeights[col] ?? 0);
        colHeights[col] = (colHeights[col] ?? 0) + row.height;
        return {x: px, y: ly};
    };

    for (const block of blocks) {
        const remaining = contentHeight - (colHeights[col] ?? 0);
        if (block.height > remaining && block.height <= contentHeight && col < fit.columns - 1 && (colHeights[col] ?? 0) > 0) {
            col++;
        }
        const blockIsHuge = block.height > contentHeight;
        for (const row of block.rows) {
            if (blockIsHuge) {
                const rem = contentHeight - (colHeights[col] ?? 0);
                if (row.height > rem && col < fit.columns - 1 && (colHeights[col] ?? 0) > 0) {
                    col++;
                }
            }
            const pos = placeRow(row);
            drawRow(ctx, row, pos.x, pos.y, fit.fontSize);
        }
    }

    ctx.restore();

    let jpegDataUrl: string;
    if ('convertToBlob' in canvas) {
        const blob = await (canvas as OffscreenCanvas).convertToBlob({type: 'image/jpeg', quality: 0.92});
        jpegDataUrl = await blobToDataUrl(blob);
    } else {
        jpegDataUrl = (canvas as HTMLCanvasElement).toDataURL('image/jpeg', 0.92);
    }
    return {width: widthPx, height: heightPx, jpegDataUrl};
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
        reader.readAsDataURL(blob);
    });
}
