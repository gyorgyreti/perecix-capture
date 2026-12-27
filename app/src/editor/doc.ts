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
  | 'arrow' | 'rect' | 'ellipse' | 'pen' | 'hi' | 'spot' | 'text' | 'bubble' | 'step' | 'stamp' | 'cover' | 'img'
  /** Nothing is there any more: a part of the picture was cut out. */
  | 'hole';
/** What is at an end of a line. */
export type End = 'none' | 'arrow' | 'sharp' | 'dot' | 'ring';
export const ENDS: End[] = ['none', 'arrow', 'sharp', 'dot', 'ring'];
export type CoverMode = 'solid' | 'blur' | 'mosaic';
export type Align = 'left' | 'center' | 'right';
export type Valign = 'top' | 'middle' | 'bottom';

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
  /** Arrow: what is at its start and at its end. */
  ends?: [End, End];
  /** Arrow: the two points that bend it, as in every drawing program (a cubic Bézier curve). */
  bend?: [Point, Point];
  /** Hand-drawn look, and how unsteady that hand is (1 to 100). */
  hand?: boolean;
  rough?: number;
  /** Spotlight: round. */
  oval?: boolean;
  pts?: Point[];
  /** The text, the number of a step, or which stamp. */
  t?: string;
  /** Letter height of a text, or the size of a step. */
  size?: number;
  /** Text and bubble: the letters. Without `font` they are the system's, without `bold` they are bold. */
  font?: string;
  bold?: boolean;
  italic?: boolean;
  under?: boolean;
  align?: Align;
  valign?: Valign;
  /** Their box, where it was dragged to another width or height; 0: as large as the text needs. */
  box?: [w: number, h: number];
  /** Space inside the box. */
  pad?: number;
  /** Turned around its top left corner, in degrees. */
  rot?: number;
  /** An empty colour is the one that is seen best; the width is in percents of the letter height. */
  line?: { on: boolean; c: string; w: number };
  shade?: Shadow;
  /** Opacity, in percents. */
  op?: number;
  /** Only on a video, while it appears or disappears: how much of it is seen (0 to 1), and how much of an arrow is drawn. Never saved. */
  show?: number;
  part?: number;
  /** Where the bubble points. */
  tail?: Point;
  mode?: CoverMode;
  /** The asset of a picture put on this one, and its own effects. */
  pic?: string;
  fx?: Fx;
  /** Only this part of it is seen: what a crop had hidden must not come back when a picture is put beside. */
  clip?: Rect;
}

export interface Shadow {
  on: boolean;
  c: string;
  dir: [number, number];
  dist: number;
  blur: number;
  op: number;
}

export interface Fx {
  edge: { st: EdgeStyle; z: number; sides: Record<Side, boolean> };
  round: { on: boolean; r: number };
  line: { on: boolean; c: string; w: number };
  shadow: Shadow;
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
  /** What `rect` was before it grew to hold the pictures that hang over its edge. */
  room?: Rect;
  /** What is under the picture: a colour, or '' for transparent. */
  paper: string;
  cuts: Cut[];
  cut: { st: Exclude<EdgeStyle, 'fade'>; z: number };
  shapes: Shape[];
  fx: Fx;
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
export const ROUGH = 50;
/** The shadow of a text, before it is changed. */
export const SHADE: Shadow = { on: false, c: '#141414', dir: [2, 2], dist: 3, blur: 3, op: 60 };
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

let counter = 0;
export const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function newDoc(asset: string, w: number, h: number, unit = 1): Doc {
  return {
    v: 1,
    base: { asset, w, h },
    unit,
    rect: [0, 0, w, h],
    keep: null,
    paper: '#ffffff',
    cuts: [],
    cut: { st: 'torn', z: 12 },
    shapes: [],
    fx: makeFx(),
    scale: 1,
  };
}

/** A shape as an earlier version saved it: a line was a kind of its own, and one point in the middle bent it. */
export function readShape(raw: Shape): Shape {
  const { mid, ...s } = raw as Shape & { mid?: Point }, k = s.k as string;
  if (s.fx) s.fx = makeFx(s.fx);
  if (k !== 'line' && k !== 'arrow') return s;
  s.k = 'arrow';
  s.ends ??= ['none', k === 'line' ? 'none' : 'arrow'];
  if (mid) {
    const to = (x: number, y: number): Point => [x + (4 * mid[0] - s.x1 - s.x2 - 2 * x) / 3, y + (4 * mid[1] - s.y1 - s.y2 - 2 * y) / 3];
    s.bend = [to(s.x1, s.y1), to(s.x2, s.y2)];
  }
  return s;
}

/** A document read from a file: fills in what an older version did not know, or refuses it. */
export function readDoc(raw: unknown): Doc | null {
  const d = raw as Doc & { style?: string };
  if (!d || d.v !== 1 || !d.base?.asset || !Array.isArray(d.shapes) || !Array.isArray(d.rect)) return null;
  const e = newDoc(d.base.asset, d.base.w, d.base.h, d.unit || 1), { style: _, ...rest } = d;
  return { ...e, ...rest, fx: makeFx(d.fx), shapes: d.shapes.map(readShape) };
}

export function assetsOf(doc: Doc): string[] {
  return [doc.base.asset, ...doc.shapes.flatMap((s) => (s.pic ? [s.pic] : []))];
}

// ---- Geometry

export const isBox = (k: ShapeKind) => ['rect', 'ellipse', 'hi', 'spot', 'cover', 'img', 'stamp', 'hole'].includes(k);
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
  if (s.bend) n.bend = [f(s.bend[0]), f(s.bend[1])];
  if (s.tail) n.tail = f(s.tail);
  return n;
}

/** What was hidden of it by a crop stays hidden, wherever it goes. */
export function moveShape(s: Shape, dx: number, dy: number): Shape {
  // A picture stays sharp only on whole pixels.
  if (s.k === 'img') [dx, dy] = [Math.round(s.x1 + dx) - s.x1, Math.round(s.y1 + dy) - s.y1];
  const n = movePoints(s, ([x, y]) => [x + dx, y + dy]);
  if (s.clip) n.clip = [s.clip[0] + dx, s.clip[1] + dy, s.clip[2], s.clip[3]];
  return n;
}

/** The two points that bend an arrow; on a straight one they are at its thirds. */
export const bendOf = (s: Shape): [Point, Point] =>
  s.bend ?? [[(2 * s.x1 + s.x2) / 3, (2 * s.y1 + s.y2) / 3], [(s.x1 + 2 * s.x2) / 3, (s.y1 + 2 * s.y2) / 3]];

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

/** From here on `rect` is what the user has set, it does not follow the pictures. */
function ownRect(doc: Doc): Doc {
  const { room: _, ...rest } = doc;
  return rest;
}

export function crop(doc: Doc, area: Rect): Doc | null {
  const r = intersect(doc.rect, area), least = 8 * doc.unit;
  if (!r || r[2] < least || r[3] < least) return null;
  return ownRect({ ...doc, rect: r.map(Math.round) as Rect });
}

/** Everything there is: the original and the pictures put beside it. */
export function fullRect(doc: Doc): Rect {
  const base: Rect = [0, 0, doc.base.w, doc.base.h];
  return union(doc.keep ?? base, ...seenPictures(doc));
}

/** Where the pictures put on this one are, without what a crop has hidden of them. */
const seenPictures = (doc: Doc): Rect[] =>
  doc.shapes.filter((s) => s.k === 'img').map((s) => (s.clip ? intersect(corners(s), s.clip) : corners(s))).filter((r) => r !== null);

export const isCropped = (doc: Doc) => {
  const f = fullRect(doc), r = doc.rect;
  return r[0] > f[0] || r[1] > f[1] || r[0] + r[2] < f[0] + f[2] || r[1] + r[3] < f[1] + f[3];
};

export const uncrop = (doc: Doc): Doc => ownRect({ ...doc, rect: union(doc.rect, fullRect(doc)) });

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
  return ownRect({ ...d, rect: [x - l, y - t, w + l + r, h + t + b] });
}

/** Is there a place where only the paper is seen? */
export function hasEmpty(doc: Doc): boolean {
  const [x, y, w, h] = doc.keep ?? [0, 0, doc.base.w, doc.base.h], r = doc.rect;
  return r[0] < x || r[1] < y || r[0] + r[2] > x + w || r[1] + r[3] > y + h || hasHoles(doc);
}
export const hasHoles = (doc: Doc) => doc.shapes.some((s) => s.k === 'hole');

/**
 * A change of the shapes. If a picture hangs over the edge after it, everything grows to hold it, and shrinks back when it
 * is taken away. What is empty then is transparent.
 */
export function withShapes(doc: Doc, f: (shapes: Shape[]) => Shape[]): Doc {
  const cold = freeze(doc), shapes = f(cold.shapes), own = doc.room ?? doc.rect;
  const all = union(own, ...seenPictures({ ...cold, shapes })), x = Math.floor(all[0]), y = Math.floor(all[1]);
  const rect: Rect = [x, y, Math.ceil(all[0] + all[2]) - x, Math.ceil(all[1] + all[3]) - y];
  const next = rect.every((v, i) => v === own[i]) ? ownRect({ ...doc, rect: own, shapes: f(doc.shapes) }) : { ...cold, shapes, rect, room: own };
  return hasEmpty(next) && !hasEmpty(doc) ? { ...next, paper: '' } : next;
}

export type Zone = 'on' | Side;

/** Where another picture goes: on this one, around the point `at` and in its own size, or beside it at the same height or width. */
export function landing(doc: Doc, pic: { w: number; h: number }, zone: Zone, at?: Point): Rect {
  const [x, y, w, h] = doc.rect, gap = BESIDE_GAP * doc.unit;
  if (zone === 'on') {
    const k = Math.min(1, w / pic.w, h / pic.h), iw = Math.round(pic.w * k), ih = Math.round(pic.h * k), c = at ?? [x + w / 2, y + h / 2];
    // It may hang over the edge, but it does not fly away from the picture.
    const near = (v: number, from: number, to: number) => Math.round(Math.max(from, Math.min(to, v)));
    return [near(c[0] - iw / 2, x - iw, x + w), near(c[1] - ih / 2, y - ih, y + h), iw, ih];
  }
  const side = zone === 'l' || zone === 'r', ih = Math.round(side ? h : (w * pic.h) / pic.w), iw = Math.round(side ? (h * pic.w) / pic.h : w);
  return [zone === 'r' ? x + w + gap : zone === 'l' ? x - gap - iw : x, zone === 'b' ? y + h + gap : zone === 't' ? y - gap - ih : y, iw, ih];
}

export function place(doc: Doc, pic: { asset: string; w: number; h: number }, zone: Zone, at?: Point): { doc: Doc; id: string } {
  const [x, y, w, h] = landing(doc, pic, zone, at), id = newId(), fx = makeFx({ edge: { z: 10, sides: { t: true, r: true, b: true, l: true } } });
  return { id, doc: withShapes(doc, (l) => [...l, { id, k: 'img', pic: pic.asset, fx, x1: x, y1: y, x2: x + w, y2: y + h }]) };
}

export const inside = (s: Rect, r: Rect) => s[0] >= r[0] && s[1] >= r[1] && s[0] + s[2] <= r[0] + r[2] && s[1] + s[3] <= r[1] + r[3];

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
    ...(doc.room && { room: box(doc.room) }),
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
