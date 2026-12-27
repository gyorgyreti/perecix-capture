// The drawings of a video as pictures, for saving it. Every drawing is drawn on black and on white by the code that draws it
// on the screen; from the two the Rust side can tell what it does to whatever is under it (crates/capture-video/src/paint.rs).
// Blurred and mosaic coverings depend on the picture under them, so only their places are sent.
import { corners, intersect, newDoc, type Doc, type Rect, type Shape } from '../editor/doc';
import { blockOf, drawOnly, drawOrder } from '../editor/render';
import type { Part } from '../lib/api';
import type { Drawn } from './draws';

/** One thing over the video, in the pixels of the recording. The order is that of drawing: the lowest is the first. */
export interface Laid {
  from: number;
  to: number;
  /** It covers something. */
  hides: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'drawn' | 'blur' | 'mosaic';
  block?: number;
  /** The name of its picture. */
  part?: string;
}

/** Whole pixels, outwards: a pixel that is only half covered would let something through. */
export function outwards(r: Rect, w: number, h: number): Rect | null {
  const x = Math.floor(r[0]), y = Math.floor(r[1]);
  return intersect([x, y, Math.ceil(r[0] + r[2]) - x, Math.ceil(r[1] + r[3]) - y], [0, 0, w, h]);
}

/** The spotlights darken everything around them together, so between two changes they are one drawing. */
export function together(spots: Drawn[]): { shapes: Shape[]; at: Part }[] {
  const ends = [...new Set(spots.flatMap((d) => d.at))].sort((a, b) => a - b);
  return ends.slice(1).flatMap((b, i) => {
    const a = ends[i], shapes = spots.filter((d) => d.at[0] <= a && d.at[1] >= b).map((d) => d.s);
    return shapes.length ? [{ shapes, at: [a, b] as Part }] : [];
  });
}

const veiled = (s: Shape) => s.k === 'cover' && (s.mode === 'blur' || s.mode === 'mosaic');

/** What has to be drawn, in its order. What is only on parts that are cut out is left out. */
export function planned(draws: Drawn[], keep: Part[], doc: Doc): { shapes: Shape[]; at: Part }[] {
  const seen = draws.filter(({ at }) => keep.some(([a, b]) => at[0] < b && at[1] > a)), of = new Map(seen.map((d) => [d.s.id, d]));
  const order = drawOrder({ ...doc, shapes: seen.map((d) => d.s) }), spots = order.filter((s) => s.k === 'spot');
  return order.flatMap((s) => (s.k !== 'spot' ? [{ shapes: [s], at: of.get(s.id)!.at }] : s === spots[0] ? together(spots.map((q) => of.get(q.id)!)) : []));
}

const sheet = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true })!;
};

/** On black above and on white below, cut to the part where it does anything. */
function twice(ctx: CanvasRenderingContext2D, doc: Doc): { at: Rect; picture: HTMLCanvasElement } | null {
  const { width: w, height: h } = ctx.canvas;
  const on = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    drawOnly(ctx, doc);
    return ctx.getImageData(0, 0, w, h);
  };
  const black = on('#000000'), white = on('#ffffff'), a = new Uint32Array(black.data.buffer), b = new Uint32Array(white.data.buffer);
  let [l, t, r, u] = [w, h, 0, 0];
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (a[i] === 0xff000000 && b[i] === 0xffffffff) continue;
      if (x < l) l = x;
      if (x >= r) r = x + 1;
      if (y < t) t = y;
      u = y + 1;
    }
  }
  if (r <= l) return null;
  const out = sheet(r - l, 2 * (u - t));
  out.putImageData(black, -l, -t, l, t, r - l, u - t);
  out.putImageData(white, -l, u - t - t, l, t, r - l, u - t);
  return { at: [l, t, r - l, u - t], picture: out.canvas };
}

export async function layersOf(draws: Drawn[], keep: Part[], w: number, h: number, unit: number): Promise<{ over: Laid[]; parts: [string, Blob][] }> {
  const doc = newDoc('', w, h, unit), over: Laid[] = [], parts: [string, Blob][] = [];
  let ctx: CanvasRenderingContext2D | null = null;
  for (const { shapes, at: [from, to] } of planned(draws, keep, doc)) {
    const [s] = shapes, hides = s.k === 'cover', place = hides ? outwards(corners(s), w, h) : null;
    if (hides && !place) continue;
    if (veiled(s)) {
      const [x, y, pw, ph] = place!;
      over.push({ from, to, hides, x, y, w: pw, h: ph, kind: s.mode as 'blur' | 'mosaic', block: blockOf(s, unit) });
      continue;
    }
    ctx ??= sheet(w, h);
    const whole = place ? [{ ...s, x1: place[0], y1: place[1], x2: place[0] + place[2], y2: place[1] + place[3] }] : shapes;
    const made = twice(ctx, { ...doc, shapes: whole });
    // What should be covered must never be left as it is.
    if (!made && hides) throw new Error('a covering is missing');
    if (!made) continue;
    const part = `over-${parts.length}`, picture = await new Promise<Blob>((ok, no) => made.picture.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
    parts.push([part, picture]);
    over.push({ from, to, hides, x: made.at[0], y: made.at[1], w: made.at[2], h: made.at[3], kind: 'drawn', part });
  }
  return { over, parts };
}
