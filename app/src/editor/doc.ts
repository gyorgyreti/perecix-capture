// The document of an edited picture: what is drawn on it, how it is cut and its effects. It is plain JSON and never
// changes in place: every edit makes a new one, so undo is only a list of the earlier ones. The original picture is kept
// apart (an "asset"), everything can be changed after saving too.
//
// Every coordinate is in the pixels of the original picture ("content"). What is shown is `rect`: it can be smaller than
// the picture (cropped) or larger (space or another picture beside it).

export type Point = [number, number];
export type Rect = [x: number, y: number, w: number, h: number];
export type EdgeStyle = 'straight' | 'torn' | 'wave' | 'saw' | 'fade';
export type Side = 't' | 'r' | 'b' | 'l';
export const SIDES: Side[] = ['t', 'r', 'b', 'l'];

export type ShapeKind =
  | 'arrow' | 'line' | 'rect' | 'ellipse' | 'pen' | 'hi' | 'spot' | 'text' | 'bubble' | 'step' | 'stamp' | 'cover' | 'img';
export type CoverMode = 'solid' | 'blur' | 'mosaic';

export interface Shape {
  id: string;
  k: ShapeKind;
  /** Start and end, or two corners. Text, bubble and step have only the first. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  c?: string;
  /** Line width. */
  w?: number;
  /** Arrow and line: the point in the middle the curve goes through. */
  mid?: Point;
  /** Hand-drawn look. */
  hand?: boolean;
  pts?: Point[];
  /** The text, the number of a step, or which stamp. */
  t?: string;
  /** Letter height of a text, or the size of a step. */
  size?: number;
  /** Where the bubble points. */
  tail?: Point;
  mode?: CoverMode;
  /** The asset of a picture put on this one, and its own effects. */
  pic?: string;
  fx?: Fx;
  /** Only this part of it is seen: what a crop had hidden must not come back when a picture is put beside. */
  clip?: Rect;
}

export interface Fx {
  edge: { st: EdgeStyle; z: number; sides: Record<Side, boolean> };
  round: { on: boolean; r: number };
  line: { on: boolean; c: string; w: number };
  shadow: { on: boolean; c: string; dir: [number, number]; dist: number; blur: number; op: number };
  back: { on: boolean; bg: number; pad: number; ratio: number };
  device: { on: boolean; kind: 'phone' | 'laptop' };
}

export interface Cut {
  dir: 'h' | 'v';
  a: number;
  b: number;
}

export interface Doc {
  v: 1;
  base: { asset: string; w: number; h: number };
  /** How many pixels one point of the screen is (2 on a Retina display): new shapes are drawn this much larger. */
  unit: number;
  rect: Rect;
  /** The part of the original that is seen, when `rect` is larger than that. */
  keep: Rect | null;
  /** What is under the picture: a colour, or '' for transparent. */
  paper: string;
  cuts: Cut[];
  cut: { st: Exclude<EdgeStyle, 'fade'>; z: number };
  shapes: Shape[];
  fx: Fx;
  /** The name of the style chosen last. */
  style?: string;
  /** The saved picture is this much larger or smaller than the original. */
  scale: number;
}

export const COLORS = ['#D43D2A', '#F5B301', '#1FA971', '#2563EB', '#141414', '#FFFFFF'] as const;
export const COLOR_KEYS = ['red', 'yellow', 'green', 'blue', 'black', 'white'] as const;
export const BACKS: [key: string, stops: string[]][] = [
  ['white', ['#ffffff']],
  ['lightgray', ['#e4e7ea']],
  ['green', ['#4e7364']],
  ['darkgray', ['#20262a']],
  ['dawn', ['#f6c28b', '#d9705a']],
  ['sea', ['#8ccbdc', '#2f5f9e']],
  ['forest', ['#b9d8cb', '#3f5e52']],
  ['evening', ['#7a7fb8', '#20263f']],
];
export const RATIOS: [label: string, value: number][] = [['', 0], ['16:9', 16 / 9], ['4:3', 4 / 3], ['1:1', 1]];
export const STAMPS = ['check', 'cross', 'warning', 'question', 'heart', 'star', '👍', '👎', '🙂', '😮', '🎉', '🔥'] as const;
/** The gap between the two parts when a band is taken out with a shaped edge, and beside a picture put next to it. */
const BAND_GAP = 8;
const BESIDE_GAP = 16;

type Partials = { [K in keyof Fx]?: Partial<Fx[K]> };

export function makeFx(over: Partials = {}): Fx {
  const d: Fx = {
    edge: { st: 'straight', z: 14, sides: { t: false, r: false, b: true, l: false } },
    round: { on: false, r: 16 },
    line: { on: false, c: '#141414', w: 3 },
    shadow: { on: false, c: '#141414', dir: [1, 2], dist: 10, blur: 14, op: 45 },
    back: { on: false, bg: 6, pad: 48, ratio: 0 },
    device: { on: false, kind: 'laptop' },
  };
  for (const k of Object.keys(over) as (keyof Fx)[]) Object.assign(d[k], over[k]);
  return d;
}

export const STYLES: [key: string, fx: Partials][] = [
  ['none', {}],
  ['shadow', { round: { on: true, r: 12 }, shadow: { on: true } }],
  ['outline', { line: { on: true } }],
  ['tornSheet', { edge: { st: 'torn', z: 16, sides: { t: false, r: true, b: true, l: false } }, shadow: { on: true } }],
  ['photo', { line: { on: true, c: '#FFFFFF', w: 18 }, shadow: { on: true, dist: 6 } }],
  ['present', { round: { on: true, r: 16 }, shadow: { on: true, dist: 14, blur: 22, op: 50 }, back: { on: true } }],
];

let counter = 0;
export const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function newDoc(asset: string, w: number, h: number, unit = 1, transparent = false): Doc {
  return {
    v: 1,
    base: { asset, w, h },
    unit,
    rect: [0, 0, w, h],
    keep: null,
    paper: transparent ? '' : '#ffffff',
    cuts: [],
    cut: { st: 'torn', z: 12 },
    shapes: [],
    fx: makeFx(),
    scale: 1,
  };
}

/** A document read from a file: fills in what an older version did not know, or refuses it. */
export function readDoc(raw: unknown): Doc | null {
  const d = raw as Doc;
  if (!d || d.v !== 1 || !d.base?.asset || !Array.isArray(d.shapes) || !Array.isArray(d.rect)) return null;
  const e = newDoc(d.base.asset, d.base.w, d.base.h, d.unit || 1);
  return { ...e, ...d, fx: makeFx(d.fx), shapes: d.shapes.map((s) => (s.fx ? { ...s, fx: makeFx(s.fx) } : s)) };
}

export function assetsOf(doc: Doc): string[] {
  return [doc.base.asset, ...doc.shapes.flatMap((s) => (s.pic ? [s.pic] : []))];
}

// ---- Geometry

export const isLine = (k: ShapeKind) => k === 'arrow' || k === 'line';
export const isBox = (k: ShapeKind) => ['rect', 'ellipse', 'hi', 'spot', 'cover', 'img', 'stamp'].includes(k);
export const corners = (s: { x1: number; y1: number; x2: number; y2: number }): Rect => [
  Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1),
];

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a[0], b[0]), y = Math.max(a[1], b[1]);
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - x, h = Math.min(a[1] + a[3], b[1] + b[3]) - y;
  return w > 0 && h > 0 ? [x, y, w, h] : null;
}

export function union(...all: Rect[]): Rect {
  const x = Math.min(...all.map((r) => r[0])), y = Math.min(...all.map((r) => r[1]));
  return [x, y, Math.max(...all.map((r) => r[0] + r[2])) - x, Math.max(...all.map((r) => r[1] + r[3])) - y];
}

export function movePoints(s: Shape, f: (p: Point) => Point): Shape {
  const [x1, y1] = f([s.x1, s.y1]), [x2, y2] = f([s.x2, s.y2]);
  const n: Shape = { ...s, x1, y1, x2, y2 };
  if (s.pts) n.pts = s.pts.map(f);
  if (s.mid) n.mid = f(s.mid);
  if (s.tail) n.tail = f(s.tail);
  return n;
}

export const moveShape = (s: Shape, dx: number, dy: number) => movePoints(s, ([x, y]) => [x + dx, y + dy]);

/** One piece of the picture along an axis: content from `a` to `b` is shown from `p`. */
export interface Seg {
  a: number;
  b: number;
  p: number;
}

export function segments(doc: Doc, dir: 'h' | 'v'): Seg[] {
  const i = dir === 'v' ? 0 : 1, start = doc.rect[i], end = start + doc.rect[i + 2];
  let parts: [number, number][] = [[start, end]];
  for (const c of doc.cuts) {
    if (c.dir !== dir) continue;
    parts = parts.flatMap(([a, b]) => ([[a, Math.min(b, c.a)], [Math.max(a, c.b), b]] as [number, number][]).filter(([x, y]) => y - x > 3));
  }
  let p = 0;
  const gap = doc.cut.st === 'straight' ? 0 : BAND_GAP * doc.unit;
  return parts.map(([a, b]) => {
    const s = { a, b, p };
    p += b - a + gap;
    return s;
  });
}

export const segsLength = (l: Seg[]) => (l.length ? l[l.length - 1].p + l[l.length - 1].b - l[l.length - 1].a : 1);

const toContent = (v: number, l: Seg[]) => {
  const s = l.find((q) => v <= q.p + q.b - q.a) ?? l[l.length - 1];
  return s ? s.a + (s === l[0] || s === l[l.length - 1] ? v - s.p : Math.max(0, Math.min(s.b - s.a, v - s.p))) : v;
};
const toShown = (v: number, l: Seg[]) => {
  const s = l.find((q) => v <= q.b) ?? l[l.length - 1];
  return s ? s.p + (v < s.a && s !== l[0] ? 0 : v - s.a) : v;
};

export interface DeviceSize {
  l: number;
  t: number;
  r: number;
  b: number;
  radius: number;
}

export interface Layout {
  cols: Seg[];
  rows: Seg[];
  /** Size of the picture itself, without margins. */
  w: number;
  h: number;
  /** Size of everything that is saved, in the pixels of the original. */
  outW: number;
  outH: number;
  /** Where the picture is in it. */
  x: number;
  y: number;
  device: DeviceSize | null;
}

export function deviceSize(kind: 'phone' | 'laptop', w: number, h: number): DeviceSize {
  if (kind === 'phone') {
    const f = Math.min(w, h) * 0.045;
    return { l: f, t: f, r: f, b: f, radius: Math.min(w, h) * 0.09 };
  }
  const f = w * 0.022;
  return { l: f + w * 0.09, t: f, r: f + w * 0.09, b: f + w * 0.045, radius: w * 0.008 };
}

/** How far the shadow reaches, so that it is not cut off at the edge of the saved picture. */
function shadowReach(fx: Fx, unit: number): [l: number, t: number, r: number, b: number] {
  if (!fx.shadow.on) return [0, 0, 0, 0];
  const s = fx.shadow, soft = s.blur * 2 * unit, dx = (s.dir[0] - 1) * s.dist * unit, dy = (s.dir[1] - 1) * s.dist * unit;
  return [Math.max(0, soft - dx), Math.max(0, soft - dy), Math.max(0, soft + dx), Math.max(0, soft + dy)];
}

export const hasFade = (fx: Fx) => fx.edge.st === 'fade' && SIDES.some((s) => fx.edge.sides[s]);
/** The outline and the shaped edges make no sense in a device's frame. */
export const outlineWidth = (doc: Doc) => (doc.fx.line.on && !hasFade(doc.fx) && !doc.fx.device.on ? doc.fx.line.w * doc.unit : 0);

export function layout(doc: Doc): Layout {
  const cols = segments(doc, 'v'), rows = segments(doc, 'h'), w = segsLength(cols), h = segsLength(rows), fx = doc.fx;
  const device = fx.device.on ? deviceSize(fx.device.kind, w, h) : null, line = outlineWidth(doc);
  let [l, t, r, b] = device ? [device.l, device.t, device.r, device.b] : [line, line, line, line];
  if (fx.back.on) {
    const pad = fx.back.pad * doc.unit;
    l += pad; t += pad; r += pad; b += pad;
  } else {
    const s = shadowReach(fx, doc.unit);
    l += s[0]; t += s[1]; r += s[2]; b += s[3];
  }
  let outW = w + l + r, outH = h + t + b;
  const ratio = fx.back.on ? RATIOS[fx.back.ratio]?.[1] ?? 0 : 0;
  if (ratio) {
    const nw = Math.max(outW, outH * ratio), nh = Math.max(outH, outW / ratio);
    l += (nw - outW) / 2; t += (nh - outH) / 2;
    outW = nw; outH = nh;
  }
  return { cols, rows, w, h, outW, outH, x: l, y: t, device };
}

export const outToContent = (l: Layout, [x, y]: Point): Point => [toContent(x - l.x, l.cols), toContent(y - l.y, l.rows)];
export const contentToOut = (l: Layout, [x, y]: Point): Point => [toShown(x, l.cols) + l.x, toShown(y, l.rows) + l.y];
export const savedSize = (doc: Doc, l = layout(doc)): [number, number] => [
  Math.max(1, Math.round(l.outW * doc.scale)), Math.max(1, Math.round(l.outH * doc.scale)),
];

// ---- Edits of the whole picture

export function crop(doc: Doc, area: Rect): Doc | null {
  const r = intersect(doc.rect, area), least = 8 * doc.unit;
  if (!r || r[2] < least || r[3] < least) return null;
  return { ...doc, rect: r.map(Math.round) as Rect };
}

/** Everything there is: the original and the pictures put beside it. */
export function fullRect(doc: Doc): Rect {
  const base: Rect = [0, 0, doc.base.w, doc.base.h];
  return union(doc.keep ?? base, ...doc.shapes.filter((s) => s.k === 'img').map(corners));
}

export const isCropped = (doc: Doc) => {
  const f = fullRect(doc), r = doc.rect;
  return r[0] > f[0] || r[1] > f[1] || r[0] + r[2] < f[0] + f[2] || r[1] + r[3] < f[1] + f[3];
};

export const uncrop = (doc: Doc): Doc => ({ ...doc, rect: union(doc.rect, fullRect(doc)) });

export function takeOut(doc: Doc, dir: 'h' | 'v', a: number, b: number): Doc | null {
  const i = dir === 'v' ? 0 : 1, start = doc.rect[i], end = start + doc.rect[i + 2];
  const from = Math.max(start, Math.round(Math.min(a, b))), to = Math.min(end, Math.round(Math.max(a, b)));
  if (to - from < 4) return null;
  const next = { ...doc, cuts: [...doc.cuts, { dir, a: from, b: to }] };
  return segments(next, dir).length ? next : null;
}

/** Before `rect` grows: what was cropped away has to stay hidden. */
function freeze(doc: Doc): Doc {
  const base: Rect = [0, 0, doc.base.w, doc.base.h], r = doc.rect;
  if (!isCropped(doc)) return doc;
  const cut = (c?: Rect | null): Rect => intersect(c ?? r, r) ?? [r[0], r[1], 0, 0];
  return { ...doc, keep: cut(doc.keep ?? base), shapes: doc.shapes.map((s) => ({ ...s, clip: cut(s.clip) })) };
}

/** Empty space around the picture, so that an explanation does not cover it. */
export function addSpace(doc: Doc, t: number, r: number, b: number, l: number): Doc {
  const d = freeze(doc), [x, y, w, h] = d.rect;
  return { ...d, paper: d.paper || '#ffffff', rect: [x - l, y - t, w + l + r, h + t + b] };
}

export type Zone = 'on' | Side;

/** Puts another picture on this one, or beside it at the same height or width. */
export function place(doc: Doc, pic: { asset: string; w: number; h: number }, zone: Zone, at?: Point): { doc: Doc; id: string } {
  const [x, y, w, h] = doc.rect, gap = BESIDE_GAP * doc.unit, k = pic.h / pic.w, id = newId();
  let iw: number, ih: number, a: number, b: number, next = doc;
  if (zone === 'on') {
    iw = Math.round(Math.min(pic.w, w * 0.4, (h * 0.6) / k));
    ih = Math.round(iw * k);
    const c = at ?? [x + w / 2, y + h / 2];
    a = Math.round(Math.max(x, Math.min(x + w - iw, c[0] - iw / 2)));
    b = Math.round(Math.max(y, Math.min(y + h - ih, c[1] - ih / 2)));
  } else {
    next = freeze(doc);
    const side = zone === 'l' || zone === 'r';
    ih = Math.round(side ? h : w * k);
    iw = Math.round(side ? h / k : w);
    a = zone === 'r' ? x + w + gap : zone === 'l' ? x - gap - iw : x;
    b = zone === 'b' ? y + h + gap : zone === 't' ? y - gap - ih : y;
    next = { ...next, paper: next.paper || '#ffffff', rect: union(doc.rect, [a, b, iw, ih]) };
  }
  const fx = makeFx({ edge: { z: 10, sides: { t: true, r: true, b: true, l: true } } });
  return { id, doc: { ...next, shapes: [...next.shapes, { id, k: 'img', pic: pic.asset, fx, x1: a, y1: b, x2: a + iw, y2: b + ih }] } };
}

/**
 * Turns everything by a quarter (or mirrors it). The caller makes the turned original (`asset`): the shapes move with it,
 * but texts and numbers stay upright.
 */
export function turn(doc: Doc, how: 'right' | 'left' | 'mirror', assets: Record<string, string>): Doc {
  const { w, h } = doc.base;
  const f = ([x, y]: Point): Point => (how === 'right' ? [h - y, x] : how === 'left' ? [y, w - x] : [w - x, y]);
  const box = ([x, y, bw, bh]: Rect): Rect => corners({ x1: f([x, y])[0], y1: f([x, y])[1], x2: f([x + bw, y + bh])[0], y2: f([x + bw, y + bh])[1] });
  const side: Record<Side, Side> = how === 'right' ? { t: 'r', r: 'b', b: 'l', l: 't' } : how === 'left' ? { t: 'l', l: 'b', b: 'r', r: 't' } : { t: 't', b: 'b', l: 'r', r: 'l' };
  const turnFx = (fx: Fx): Fx => {
    const sides = { ...fx.edge.sides };
    for (const s of SIDES) sides[side[s]] = fx.edge.sides[s];
    return { ...fx, edge: { ...fx.edge, sides } };
  };
  const swap = how !== 'mirror';
  return {
    ...doc,
    base: { asset: assets[doc.base.asset], w: swap ? h : w, h: swap ? w : h },
    rect: box(doc.rect),
    keep: doc.keep && box(doc.keep),
    cuts: doc.cuts.map((c) => {
      const [x, y, bw, bh] = box(c.dir === 'h' ? [0, c.a, 1, c.b - c.a] : [c.a, 0, c.b - c.a, 1]);
      const dir = swap ? (c.dir === 'h' ? 'v' : 'h') : c.dir;
      return dir === 'h' ? { dir, a: y, b: y + bh } : { dir, a: x, b: x + bw };
    }),
    fx: turnFx(doc.fx),
    shapes: doc.shapes.map((s) => {
      const n = movePoints(s, f);
      if (s.clip) n.clip = box(s.clip);
      if (s.fx) n.fx = turnFx(s.fx);
      if (s.pic) n.pic = assets[s.pic];
      if (isBox(s.k)) {
        const [x, y, bw, bh] = corners(n);
        // A stamp stays upright, so its box keeps its shape around the same middle.
        if (s.k === 'stamp') { const [, , ow, oh] = corners(s); return { ...n, x1: x + bw / 2 - ow / 2, y1: y + bh / 2 - oh / 2, x2: x + bw / 2 + ow / 2, y2: y + bh / 2 + oh / 2 }; }
        return { ...n, x1: x, y1: y, x2: x + bw, y2: y + bh };
      }
      return n;
    }),
  };
}

export function nextStep(doc: Doc): string {
  return String(doc.shapes.reduce((n, s) => (s.k === 'step' ? Math.max(n, Number(s.t) || 0) : n), 0) + 1);
}
