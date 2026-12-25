// The files made of a document: PNG, JPG, WebP, PDF, and the pages for printing.

import { layout, savedSize, type Doc } from './doc';
import { makePdf, type Page } from './pdf';
import { canvas, renderSaved, type Assets } from './render';
import { FONT } from './text';

export type Format = 'png' | 'jpg' | 'webp' | 'pdf';
export type PdfKind = 'one' | 'a4';
export interface Notes {
  title: string;
  /** Web address, if known. */
  url?: string;
  /** Already in the reader's language. */
  date: string;
}

export const blobOf = (c: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('the picture is too large'))), type, quality));

/** JPG and PDF know no transparency. */
function onWhite(c: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = c.getContext('2d')!;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.restore();
  return c;
}

const A4 = { w: 595.28, h: 841.89, side: 28, edge: 24, line: 22 };

/** Where to break a long picture: the calmest row near the end of the page, so that no line of text is cut in two. */
export function breakRow(c: HTMLCanvasElement, from: number, most: number): number {
  if (from + most >= c.height) return c.height;
  const span = Math.max(1, Math.round(most * 0.18)), top = from + most - span, { data } = c.getContext('2d')!.getImageData(0, top, c.width, span);
  let best = most, calm = Infinity;
  for (let y = span - 1; y >= 0; y--) {
    let v = 0;
    for (let x = 1, i = y * c.width * 4 + 4; x < c.width; x++, i += 4) {
      v += Math.abs(data[i] - data[i - 4]) + Math.abs(data[i + 1] - data[i - 3]) + Math.abs(data[i + 2] - data[i - 2]);
      if (v >= calm) break;
    }
    if (v < calm) {
      calm = v;
      best = most - span + y;
      if (!v) break;
    }
  }
  return from + Math.max(1, best);
}

function line(ctx: CanvasRenderingContext2D, k: number, y: number, left: string, right: string) {
  ctx.font = `${8.5 * k}px ${FONT}`;
  ctx.fillStyle = '#5b5f64';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillText(right, (A4.w - A4.side) * k, y * k);
  ctx.textAlign = 'left';
  let t = left;
  const room = (A4.w - 2 * A4.side - 12) * k - ctx.measureText(right).width;
  if (ctx.measureText(t).width > room) {
    while (t && ctx.measureText(`${t}…`).width > room) t = t.slice(0, -1);
    t += '…';
  }
  ctx.fillText(t, A4.side * k, y * k);
}

export function a4Pages(doc: Doc, assets: Assets, notes: Notes | null, whole = onWhite(renderSaved(doc, assets))): HTMLCanvasElement[] {
  const wide = A4.w - 2 * A4.side, top = A4.edge + (notes ? A4.line : 0), tall = A4.h - 2 * top;
  // A small picture is not enlarged above its size on the screen.
  const width = Math.min(wide, (whole.width / doc.unit) * 0.75), k = Math.min(whole.width / width, 5), perPage = Math.floor((tall * whole.width) / width);
  const cuts = [0];
  while (cuts[cuts.length - 1] < whole.height) cuts.push(breakRow(whole, cuts[cuts.length - 1], perPage));
  return cuts.slice(1).map((end, i) => {
    const from = cuts[i], [c, ctx] = canvas(A4.w * k, A4.h * k);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(whole, 0, from, whole.width, end - from, ((A4.w - width) / 2) * k, top * k, width * k, ((end - from) * width * k) / whole.width);
    if (notes) {
      line(ctx, k, A4.edge + 4, notes.title, '');
      line(ctx, k, A4.h - A4.edge - 4, notes.url ?? notes.date, notes.url ? `${notes.date}   ${i + 1} / ${cuts.length - 1}` : `${i + 1} / ${cuts.length - 1}`);
    }
    return c;
  });
}

function longPage(doc: Doc, whole: HTMLCanvasElement, notes: Notes | null): Page {
  // A PDF page may not be longer than 14400 points.
  const pt = Math.min(0.75 / doc.unit, 14000 / whole.height, 14000 / whole.width);
  if (!notes) return { canvas: whole, w: whole.width * pt, h: whole.height * pt };
  const u = doc.unit, band = Math.round(34 * u), [c, ctx] = canvas(whole.width, whole.height + 2 * band);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(whole, 0, band);
  ctx.fillStyle = '#5b5f64';
  ctx.font = `${12 * u}px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(notes.title, 14 * u, band / 2, c.width - 28 * u);
  ctx.fillText([notes.url, notes.date].filter(Boolean).join('   '), 14 * u, c.height - band / 2, c.width - 28 * u);
  return { canvas: c, w: c.width * pt, h: c.height * pt };
}

export async function makeFile(doc: Doc, assets: Assets, format: Format, notes: Notes, pdf: { kind: PdfKind; notes: boolean } = { kind: 'one', notes: false }): Promise<Blob> {
  if (format !== 'pdf') {
    const c = renderSaved(doc, assets);
    if (format === 'jpg') return blobOf(onWhite(c), 'image/jpeg', 0.92);
    // Safari's engine can't write WebP and gives a PNG instead: the app turns that into WebP.
    return blobOf(c, format === 'webp' ? 'image/webp' : 'image/png', format === 'webp' ? 0.92 : undefined);
  }
  const whole = onWhite(renderSaved(doc, assets)), said = pdf.notes ? notes : null;
  const pages = pdf.kind === 'one' ? [longPage(doc, whole, said)] : a4Pages(doc, assets, said, whole).map((c) => ({ canvas: c, w: A4.w, h: A4.h }));
  return makePdf(pages, notes.title);
}

/** A small picture for the library and the strip of pictures. */
export function thumbnail(doc: Doc, assets: Assets): Promise<Blob> {
  const [w, h] = savedSize(doc, layout(doc));
  return blobOf(renderSaved(doc, assets, [0, 0, w, Math.min(h, w * 1.2)], 480), 'image/png');
}
