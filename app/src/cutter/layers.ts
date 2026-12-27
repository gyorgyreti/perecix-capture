// The drawings of a video as pictures, for saving it. Every drawing is drawn on black and on white by the code that draws it
// on the screen; from the two the Rust side can tell what it does to whatever is under it (crates/capture-video/src/paint.rs).
// Blurred and mosaic coverings depend on the picture under them, so only their places are sent.
import { corners, intersect, newDoc, type Doc, type Rect, type Shape } from '../editor/doc';
import { blockOf, drawOnly, drawOrder } from '../editor/render';
import type { Part } from '../lib/api';
import { changes, lookAt, same } from './motion';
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

/** What is drawn at once, and on which pictures. */
export interface Turn {
  shapes: Shape[];
  at: Part;
}

/** The pictures of the recording that get into the finished video; into a GIF only every third (`GIF_EVERY` in export.rs). */
export function wanted(keep: Part[], every = 1): number[] {
  const out: number[] = [];
  let n = 0;
  for (const [a, b] of keep) for (let t = a; t < b; t++) if (n++ % every === 0) out.push(t);
  return out;
}

/**
 * Drawings that are seen together during `at`. If one of them moves or appears slowly, there is a turn for every picture on
 * which it is different. Each turn lasts until the next one, so there is never a picture between two without them.
 */
export function turns(draws: Drawn[], at: Part, pictures: number[]): Turn[] {
  if (!draws.some(changes)) return [{ shapes: draws.map((d) => d.s), at }];
  const out: Turn[] = [];
  for (const t of pictures) {
    if (t < at[0] || t >= at[1]) continue;
    const shapes = draws.map((d) => lookAt(d, t)), was: Turn | undefined = out[out.length - 1];
    if (was && shapes.every((s, i) => same(s, was.shapes[i]))) continue;
    if (was) was.at = [was.at[0], t];
    out.push({ shapes, at: [was ? t : at[0], at[1]] });
  }
  return out.length ? out : [{ shapes: draws.map((d) => lookAt(d, at[0])), at }];
}

/** The spotlights darken everything around them together, so between two changes they are one drawing. */
export function together(spots: Drawn[], pictures: number[] = []): Turn[] {
  const ends = [...new Set(spots.flatMap((d) => d.at))].sort((a, b) => a - b);
  return ends.slice(1).flatMap((b, i) => {
    const a = ends[i], seen = spots.filter((d) => d.at[0] <= a && d.at[1] >= b);
    return seen.length ? turns(seen, [a, b], pictures) : [];
  });
}

const veiled = (s: Shape) => s.k === 'cover' && (s.mode === 'blur' || s.mode === 'mosaic');

/** What has to be drawn, in its order. What is only on parts that are cut out is left out. */
export function planned(draws: Drawn[], keep: Part[], doc: Doc, every = 1): Turn[] {
  const pictures = draws.some(changes) ? wanted(keep, every) : [];
  const seen = draws.filter(({ at }) => keep.some(([a, b]) => at[0] < b && at[1] > a)), of = new Map(seen.map((d) => [d.s.id, d]));
  const order = drawOrder({ ...doc, shapes: seen.map((d) => d.s) }), spots = order.filter((s) => s.k === 'spot');
  return order.flatMap((s) => (s.k !== 'spot' ? turns([of.get(s.id)!], of.get(s.id)!.at, pictures) : s === spots[0] ? together(spots.map((q) => of.get(q.id)!), pictures) : []));
}

const sheet = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true })!;
};

interface Both {
  /** The part where it does anything. */
  at: Rect;
  black: ImageData;
  white: ImageData;
}

/** What it does to black and to white in this part of the picture (whole pixels), `k` times as large. */
function both(ctx: CanvasRenderingContext2D, doc: Doc, [x, y, pw, ph]: Rect, k = 1): Both | null {
  const w = Math.ceil(pw * k), h = Math.ceil(ph * k);
  const on = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.scale(k, k);
    ctx.translate(-x, -y);
    drawOnly(ctx, doc);
    ctx.restore();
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
  return r <= l ? null : { at: [l, t, r - l, u - t], black, white };
}

/** On black above and on white below, cut to the part where it does anything. */
function twice(ctx: CanvasRenderingContext2D, doc: Doc, area: Rect): { at: Rect; picture: HTMLCanvasElement } | null {
  const made = both(ctx, doc, area);
  if (!made) return null;
  const { at: [l, t, w, h], black, white } = made, out = sheet(w, 2 * h);
  out.putImageData(black, -l, -t, l, t, w, h);
  out.putImageData(white, -l, h - t, l, t, w, h);
  return { at: [area[0] + l, area[1] + t, w, h], picture: out.canvas };
}

/** The small picture in which it is looked for first where something that moves is: most of it is far smaller than the video. */
const ROUGHLY = 1 / 8;
function roughly(ctx: CanvasRenderingContext2D, doc: Doc, w: number, h: number): Rect {
  const made = both(ctx, doc, [0, 0, w, h], ROUGHLY);
  // A thin line may be too faint in it to be found.
  if (!made) return [0, 0, w, h];
  const [x, y, pw, ph] = made.at.map((v) => v / ROUGHLY), more = 2 / ROUGHLY;
  return intersect([x - more, y - more, pw + 2 * more, ph + 2 * more], [0, 0, w, h])!;
}

/**
 * `every`: only every so many pictures of the finished video are needed. `step` hears how much is done, 0 to 1, and how many layers
 * there will be, and tells whether to go on; if not, there is no answer.
 */
export async function layersOf(draws: Drawn[], keep: Part[], w: number, h: number, unit: number, every = 1, step: (done: number, layers: number) => boolean = () => true): Promise<{ over: Laid[]; parts: [string, Blob][] } | null> {
  const doc = newDoc('', w, h, unit), over: Laid[] = [], parts: [string, Blob][] = [], plan = planned(draws, keep, doc, every);
  const moving = new Set(draws.filter(changes).map((d) => d.s.id));
  let ctx: CanvasRenderingContext2D | null = null, n = 0;
  for (const { shapes, at: [from, to] } of plan) {
    if (!step(n++ / plan.length, plan.length)) return null;
    const [s] = shapes, hides = s.k === 'cover', place = hides ? outwards(corners(s), w, h) : null;
    if (hides && !place) continue;
    if (veiled(s)) {
      const [x, y, pw, ph] = place!;
      over.push({ from, to, hides, x, y, w: pw, h: ph, kind: s.mode as 'blur' | 'mosaic', block: blockOf(s, unit) });
      continue;
    }
    ctx ??= sheet(w, h);
    const whole = place ? [{ ...s, x1: place[0], y1: place[1], x2: place[0] + place[2], y2: place[1] + place[3] }] : shapes;
    const what = { ...doc, shapes: whole }, made = twice(ctx, what, place ?? (shapes.some((q) => moving.has(q.id)) ? roughly(ctx, what, w, h) : [0, 0, w, h]));
    // What should be covered must never be left as it is.
    if (!made && hides) throw new Error('a covering is missing');
    if (!made) continue;
    const part = `over-${parts.length}`, picture = await new Promise<Blob>((ok, no) => made.picture.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
    parts.push([part, picture]);
    over.push({ from, to, hides, x: made.at[0], y: made.at[1], w: made.at[2], h: made.at[3], kind: 'drawn', part });
  }
  return { over, parts };
}
