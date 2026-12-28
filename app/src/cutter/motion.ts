// Drawings that move on a video, and how they appear and disappear. A drawing that moves has points on its row: each holds
// where the drawing is and how large at that picture, and between two of them it goes from one to the other. The first of
// them is where it appears. Two points at the same place: it stands still.
// Everything else of it (its colour, its words) is the same all along, and stays in the drawing itself.
import { bendOf, corners, isBox, type Point, type Shape } from '../editor/doc';
import { fromBox, isText, textBox } from '../editor/text';
import type { Drawn } from './draws';

export type Ease = 'soft' | 'even' | 'jump' | 'accelerate' | 'decelerate' | 'spring' | 'bounce' | 'shake';
export const EASES: Ease[] = ['soft', 'even', 'jump', 'accelerate', 'decelerate', 'spring', 'bounce', 'shake'];
export const allowedEase = (e: Ease, cover: boolean) => !cover || !['spring', 'bounce', 'shake'].includes(e);

const PLACE = ['x1', 'y1', 'x2', 'y2', 'bend', 'tail', 'pts', 'size', 'box', 'pad', 'rot'] as const;
export type Place = Pick<Shape, (typeof PLACE)[number]>;

export interface Key {
  /** The picture of the recording it belongs to. */
  t: number;
  s: Place;
  /** How it goes on from here to the next one. */
  ease: Ease;
}

/** How it appears: slowly, or (an arrow) as if it was just being drawn; without this it is there at once. */
export type Coming = 'fade' | 'draw';
/** For this many pictures (half a second), at most for half of the time it is seen. */
export const LASTS = 15;
/** Drawings of 1.3 do not say how long. */
const FADE = 9, DRAW = 16;

/** Two points are at least this far from each other; nearer to one, that one is meant. */
export const APART = 3;
/** Less than this can't be seen, in pixels. */
const SEEN = 0.02;

export function placeOf(s: Shape): Place {
  const out = Object.fromEntries(PLACE.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) as unknown as Place;
  if (!isBox(s.k)) return out;
  // A box may have been drawn from any of its corners: between two such places it would turn inside out.
  const [x1, y1, w, h] = corners(s);
  return { ...out, x1, y1, x2: x1 + w, y2: y1 + h };
}

function placed(s: Shape, p: Place): Shape {
  const n: Partial<Shape> = { ...s };
  for (const k of PLACE) delete n[k];
  return { ...(n as Shape), ...p };
}

/** Without what belongs only to the picture that is seen now. */
export function plain(s: Shape): Shape {
  if (s.show === undefined && s.part === undefined) return s;
  const { show: _, part: __, ...rest } = s;
  return rest;
}

const numbers = (s: Shape): number[] => {
  const p = placeOf(s);
  return [p.x1, p.y1, p.x2, p.y2, p.size ?? 0, p.pad ?? 0, p.rot ?? 0, ...(p.box ?? [0, 0]), ...(s.k === 'arrow' ? bendOf(s).flat() : []), ...(p.tail ?? []), ...(p.pts ?? []).flat()];
};
/** Do both look the same on a picture? */
export const same = (a: Shape, b: Shape) => a.show === b.show && a.part === b.part && samePlace(a, b);
/** Are both at the same place and of the same size? */
export function samePlace(a: Shape, b: Shape): boolean {
  const p = numbers(a), q = numbers(b);
  return p.length === q.length && p.every((v, i) => Math.abs(v - q[i]) < SEEN);
}

function between(a: Shape, b: Shape, u: number): Shape {
  const mix = (p: number, q: number) => p + (q - p) * u, both = (p: Point, q: Point): Point => [mix(p[0], q[0]), mix(p[1], q[1])];
  const n: Shape = { ...a, x1: mix(a.x1, b.x1), y1: mix(a.y1, b.y1), x2: mix(a.x2, b.x2), y2: mix(a.y2, b.y2) };
  if (a.bend || b.bend) {
    const p = bendOf(a), q = bendOf(b);
    n.bend = [both(p[0], q[0]), both(p[1], q[1])];
  }
  if (a.tail && b.tail) n.tail = both(a.tail, b.tail);
  if (a.pts && b.pts && a.pts.length === b.pts.length) n.pts = a.pts.map((p, i) => both(p, b.pts![i]));
  if (a.size && b.size) n.size = Math.max(1, mix(a.size, b.size));
  if (a.pad || b.pad) n.pad = Math.max(0, mix(a.pad ?? 0, b.pad ?? 0));
  if (!isText(a.k)) return n;
  if (a.box || b.box) {
    // Without a side of its own it is as large there as its text.
    const side = (i: 0 | 1, of: 'w' | 'h') => (a.box?.[i] || b.box?.[i] ? mix(a.box?.[i] || textBox(a)[of], b.box?.[i] || textBox(b)[of]) : 0);
    n.box = [Math.max(0, side(0, 'w')), Math.max(0, side(1, 'h'))];
  }
  const turn = ((((b.rot ?? 0) - (a.rot ?? 0) + 180) % 360) + 360) % 360 - 180;
  if (!turn) return n;
  // It turns around its middle, the shorter way.
  const middle = (s: Shape) => fromBox(s, [textBox(s).w / 2, textBox(s).h / 2]), to = both(middle(a), middle(b));
  const m: Shape = { ...n, rot: (a.rot ?? 0) + turn * u }, now = middle(m);
  return { ...m, x1: m.x1 + to[0] - now[0], y1: m.y1 + to[1] - now[1] };
}

// The menu, the editor and rendered frames share the same curves.
export const speed: Record<Ease, (u: number) => number> = {
  soft: u => u * u * (3 - 2 * u),
  even: u => u,
  jump: u => u < 1 ? 0 : 1,
  accelerate: u => u * u,
  decelerate: u => u * (2 - u),
  spring: u => 1 + (u - 1) ** 2 * (2.6 * u - 1),
  bounce: u => {
    const x = u * 2.75;
    if (x < 1) return x * x;
    if (x < 2) return (x - 1.5) ** 2 + 0.75;
    if (x < 2.5) return (x - 2.25) ** 2 + 0.9375;
    return (x - 2.625) ** 2 + 0.984375;
  },
  shake: u => u + 0.36 * u * (1 - u) * Math.sin(10 * Math.PI * u),
};

/** Is it not the same on every picture? */
export const changes = (d: Drawn) => !!(d.keys || d.in || d.out);

/** How many pictures long it appears or disappears. */
export function lasts(d: Drawn, side: 'in' | 'out'): number {
  const wish = side === 'out' ? (d.outFor ?? FADE) : (d.inFor ?? (d.in === 'draw' ? DRAW : FADE));
  return Math.min(wish, (d.at[1] - d.at[0]) >> 1);
}

const last = new WeakMap<Drawn, { t: number; whole: boolean; s: Shape }>();

/**
 * What the drawing is like on this picture. Asked again for the same one, it is the same object. `whole`: also while it
 * appears or disappears all of it is seen, so that it can be worked on.
 */
export function lookAt(d: Drawn, t: number, whole = false): Shape {
  if (!changes(d)) return d.s;
  const had = last.get(d);
  if (had?.t === t && had.whole === whole) return had.s;
  let s = placeAt(d, t);
  if (!whole) {
    const [a, b] = d.at, u = (t - a + 1) / (lasts(d, 'in') + 1), v = (b - t) / (lasts(d, 'out') + 1);
    if (d.in && u < 1) s = { ...s, [d.in === 'draw' ? 'part' : 'show']: u };
    if (d.out && v < 1) s = { ...s, show: v };
  }
  last.set(d, { t, whole, s });
  return s;
}

/** The points that count: what is behind its end does not. */
const counting = (d: Drawn) => (d.stay ? d.keys!.filter((k, i) => !i || k.t < d.at[1]) : d.keys!);

function placeAt(d: Drawn, t: number): Shape {
  if (!d.keys) return d.s;
  const keys = counting(d), i = keys.findIndex((k) => k.t > t), full = (k: Key) => placed(d.s, k.s);
  let s: Shape;
  if (i === 0) s = full(keys[0]);
  else if (i < 0) s = full(keys[keys.length - 1]);
  else {
    const a = keys[i - 1], b = keys[i];
    const u = speed[allowedEase(a.ease, d.s.k === 'cover') ? a.ease : 'soft']((t - a.t) / (b.t - a.t));
    s = u ? between(full(a), full(b), u) : full(a);
  }
  return s;
}

/** Which point is meant at this picture, or -1. */
export function keyNear(keys: Key[], t: number): number {
  let best = -1;
  keys.forEach((k, i) => {
    if (Math.abs(k.t - t) < APART && (best < 0 || Math.abs(k.t - t) < Math.abs(keys[best].t - t))) best = i;
  });
  return best;
}

/** It is like `s` at this picture: the point there changes, or there is a new one. */
export function keyed(keys: Key[], t: number, s: Shape): Key[] {
  const near = keyNear(keys, t), p = placeOf(s);
  if (near >= 0) return keys.map((k, i) => (i === near ? { ...k, s: p } : k));
  const n = keys.filter((k) => k.t < t).length;
  return [...keys.slice(0, n), { t, s: p, ease: n ? keys[n - 1].ease : 'soft' }, ...keys.slice(n)];
}

/** It is like `s` at this picture. If it was standing still until now, it begins to move from where it appears. */
export function movedTo(d: Drawn, t: number, s: Shape): Drawn {
  // On the picture where it disappears there is no room for one more point: it is beside that.
  const at = Math.min(t, d.at[1] - 2);
  if (!d.keys && at - d.at[0] < APART) return { ...d, s };
  return { ...d, s, keys: keyed(d.keys ?? [{ t: d.at[0], s: placeOf(d.s), ease: 'soft' }], at, s) };
}

export const without = (d: Drawn, i: number): Drawn => tidy({ ...d, keys: d.keys!.filter((_, n) => n !== i) });

/** The first point is where it appears, and with only that one it does not move. */
export function tidy(d: Drawn): Drawn {
  const { keys, ...rest } = d, [a] = d.at;
  if (!keys?.length) return rest;
  if (keys.length === 1) return { ...rest, s: placed(d.s, keys[0].s) };
  const n = keys.filter((k) => k.t <= a).length, from = keys[Math.max(0, n - 1)], later = keys.slice(n);
  if (n) later.unshift({ ...from, t: a, s: placeOf(placeAt(d, a)) });
  else if (from.t - a < APART) later[0] = { ...from, t: a };
  else later.unshift({ t: a, s: from.s, ease: 'soft' });
  return later.length > 1 ? { ...rest, keys: later } : { ...rest, s: placed(d.s, later[0].s) };
}

export const eased = (d: Drawn, i: number, ease: Ease): Drawn => ({ ...d, keys: d.keys!.map((k, n) => (n === i ? { ...k, ease } : k)) });

/** Is there a point after this one that it goes to? */
export const goesOn = (d: Drawn, i: number) => !!d.keys && i + 1 < counting(d).length;
/** Does it stand still from this point on until the next one, or until it disappears? */
export const stands = (d: Drawn, i: number) => !goesOn(d, i) || samePlace(placed(d.s, d.keys![i].s), placed(d.s, d.keys![i + 1].s));

/** A copy goes the same way as the one it was made of, from where it was put. */
export function copied(keys: Key[], from: Shape, to: Shape): Key[] {
  const a = placeOf(from), b = placeOf(to), dx = b.x1 - a.x1, dy = b.y1 - a.y1, by = ([x, y]: Point): Point => [x + dx, y + dy];
  return keys.map(({ s, ...k }) => ({
    ...k,
    s: { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.bend && { bend: [by(s.bend[0]), by(s.bend[1])] as [Point, Point] }), ...(s.tail && { tail: by(s.tail) }), ...(s.pts && { pts: s.pts.map(by) }) },
  }));
}

export interface Trail {
  /** The way of it, and at an arrow also that of its other end. */
  lines: Point[][];
  /** Where the points are; those at the same place are one. */
  stops: { p: Point; n: number[] }[];
  /** What it is like at each of them. */
  looks: Shape[];
}

/** `near`: two points closer than this are shown as one. Those after it has disappeared are left out. */
export function trailOf(d: Drawn, near: number): Trail {
  const keys = d.keys?.filter((k) => k.t < d.at[1]) ?? [], looks = keys.length ? keys.map((k) => placed(d.s, k.s)) : [d.s], stops: Trail['stops'] = [];
  const middle = (s: Shape): Point => {
    if (s.k === 'arrow') return [s.x2, s.y2];
    if (s.k === 'step') return [s.x1, s.y1];
    if (isText(s.k)) return fromBox(s, [textBox(s).w / 2, textBox(s).h / 2]);
    if (s.k !== 'pen' || !s.pts?.length) return [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2];
    const xs = s.pts.map((p) => p[0]), ys = s.pts.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  };
  looks.map(middle).forEach((p, i) => {
    const at = stops.find((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) < near);
    if (at) at.n.push(i);
    else stops.push({ p, n: [i] });
  });
  /** Where it jumps there is no way. */
  const way = (f: (s: Shape) => Point) => looks.reduce<Point[][]>((l, s, i) => (i && keys[i - 1].ease !== 'jump' ? [...l.slice(0, -1), [...l[l.length - 1], f(s)]] : [...l, [f(s)]]), []);
  return { lines: [...way(middle), ...(d.s.k === 'arrow' ? way((s) => [s.x1, s.y1]) : [])].filter((l) => l.length > 1), stops, looks };
}

/** The points that were saved, if they can be trusted. */
export function readKeys(raw: unknown, k: Shape['k']): Key[] {
  const n = (v: unknown): v is number => Number.isFinite(v), point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(n);
  const out: Key[] = [];
  for (const q of (Array.isArray(raw) ? raw : []) as Key[]) {
    const s = q?.s;
    if (!s || !n(q.t) || ![s.x1, s.y1, s.x2, s.y2].every(n) || ![s.size, s.pad, s.rot].every((v) => v === undefined || n(v))) continue;
    if ((s.tail && !point(s.tail)) || (s.box && !point(s.box)) || (s.bend && !(Array.isArray(s.bend) && s.bend.length === 2 && s.bend.every(point))) || (s.pts && !(Array.isArray(s.pts) && s.pts.every(point)))) continue;
    out.push({ t: Math.round(q.t), s: placeOf({ ...s, id: '', k }), ease: EASES.includes(q.ease) && allowedEase(q.ease, k === 'cover') ? q.ease : 'soft' });
  }
  return out.sort((a, b) => a.t - b.t).filter((q, i, l) => !i || q.t > l[i - 1].t);
}
