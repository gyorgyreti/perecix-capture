// Drawings that move on a video. A drawing that moves has points on its strip: each holds where the drawing is and how large
// at that picture, and between two of them it goes from one to the other. Two points at the same place: it stands still.
// Everything else of it (its colour, its words) is the same all along, and stays in the drawing itself.
import { bendOf, corners, isBox, type Point, type Shape } from '../editor/doc';
import { fromBox, isText, textBox } from '../editor/text';
import type { Drawn } from './draws';

export type Ease = 'soft' | 'even' | 'jump';
export const EASES: Ease[] = ['soft', 'even', 'jump'];

const PLACE = ['x1', 'y1', 'x2', 'y2', 'bend', 'tail', 'pts', 'size', 'box', 'pad', 'rot'] as const;
export type Place = Pick<Shape, (typeof PLACE)[number]>;

export interface Key {
  /** The picture of the recording it belongs to. */
  t: number;
  s: Place;
  /** How it goes on from here to the next one. */
  ease: Ease;
}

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

const numbers = (s: Shape): number[] => {
  const p = placeOf(s);
  return [p.x1, p.y1, p.x2, p.y2, p.size ?? 0, p.pad ?? 0, p.rot ?? 0, ...(p.box ?? [0, 0]), ...(s.k === 'arrow' ? bendOf(s).flat() : []), ...(p.tail ?? []), ...(p.pts ?? []).flat()];
};
/** Are both at the same place and of the same size? */
export function same(a: Shape, b: Shape): boolean {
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
  if (a.size && b.size) n.size = mix(a.size, b.size);
  if (a.pad || b.pad) n.pad = mix(a.pad ?? 0, b.pad ?? 0);
  if (!isText(a.k)) return n;
  if (a.box || b.box) {
    // Without a side of its own it is as large there as its text.
    const side = (i: 0 | 1, of: 'w' | 'h') => (a.box?.[i] || b.box?.[i] ? mix(a.box?.[i] || textBox(a)[of], b.box?.[i] || textBox(b)[of]) : 0);
    n.box = [side(0, 'w'), side(1, 'h')];
  }
  const turn = ((((b.rot ?? 0) - (a.rot ?? 0) + 180) % 360) + 360) % 360 - 180;
  if (!turn) return n;
  // It turns around its middle, the shorter way.
  const middle = (s: Shape) => fromBox(s, [textBox(s).w / 2, textBox(s).h / 2]), to = both(middle(a), middle(b));
  const m: Shape = { ...n, rot: (a.rot ?? 0) + turn * u }, now = middle(m);
  return { ...m, x1: m.x1 + to[0] - now[0], y1: m.y1 + to[1] - now[1] };
}

const speed: Record<Ease, (u: number) => number> = { soft: (u) => u * u * (3 - 2 * u), even: (u) => u, jump: () => 0 };

const last = new WeakMap<Drawn, { t: number; s: Shape }>();

/** What the drawing is like on this picture. Asked again for the same one, it is the same object. */
export function lookAt(d: Drawn, t: number): Shape {
  if (!d.keys?.length) return d.s;
  const had = last.get(d);
  if (had?.t === t) return had.s;
  const { keys } = d, i = keys.findIndex((k) => k.t > t), full = (k: Key) => placed(d.s, k.s);
  let s: Shape;
  if (i === 0) s = full(keys[0]);
  else if (i < 0) s = full(keys[keys.length - 1]);
  else {
    const a = keys[i - 1], b = keys[i];
    const u = speed[a.ease]((t - a.t) / (b.t - a.t));
    s = u ? between(full(a), full(b), u) : full(a);
  }
  last.set(d, { t, s });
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

/** Without points it is again a drawing that stands still, as it was on the picture `t`. */
export function still(d: Drawn, t: number): Drawn {
  return { s: lookAt(d, t), at: d.at };
}

export function without(d: Drawn, i: number): Drawn {
  const keys = d.keys!.filter((_, n) => n !== i);
  return keys.length ? { ...d, keys } : still(d, d.keys![0].t);
}

export const eased = (d: Drawn, i: number, ease: Ease): Drawn => ({ ...d, keys: d.keys!.map((k, n) => (n === i ? { ...k, ease } : k)) });

/** A point moved in time: it stays on the strip, and between its neighbours. */
export function rekeyed(d: Drawn, i: number, t: number): Drawn {
  const keys = d.keys!, from = Math.max(d.at[0], i ? keys[i - 1].t + APART : -Infinity), to = Math.min(d.at[1] - 1, i < keys.length - 1 ? keys[i + 1].t - APART : Infinity);
  return from > to ? d : { ...d, keys: keys.map((k, n) => (n === i ? { ...k, t: Math.max(from, Math.min(to, Math.round(t))) } : k)) };
}

/** Does it stand still between this point and the next one? */
export const stands = (d: Drawn, i: number) => same(placed(d.s, d.keys![i].s), placed(d.s, d.keys![i + 1].s));

/** A copy goes the same way as the one it was made of, from where it was put. */
export function copied(keys: Key[] | undefined, from: Shape, to: Shape): Key[] | undefined {
  const a = placeOf(from), b = placeOf(to), dx = b.x1 - a.x1, dy = b.y1 - a.y1, by = ([x, y]: Point): Point => [x + dx, y + dy];
  return keys?.map(({ s, ...k }) => ({
    ...k,
    s: { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, ...(s.bend && { bend: [by(s.bend[0]), by(s.bend[1])] as [Point, Point] }), ...(s.tail && { tail: by(s.tail) }), ...(s.pts && { pts: s.pts.map(by) }) },
  }));
}

export interface Trail {
  /** The way of it, and at an arrow also that of its other end. */
  lines: Point[][];
  /** Where the points are; those at the same place are one. */
  stops: { p: Point; n: number[] }[];
}

/** `near`: two points closer than this are shown as one. */
export function trailOf(d: Drawn, near: number): Trail | null {
  if (!d.keys || d.keys.length < 2) return null;
  const looks = d.keys.map((k) => placed(d.s, k.s)), stops: Trail['stops'] = [];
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
  const way = (f: (s: Shape) => Point) => looks.reduce<Point[][]>((l, s, i) => (i && d.keys![i - 1].ease !== 'jump' ? [...l.slice(0, -1), [...l[l.length - 1], f(s)]] : [...l, [f(s)]]), []);
  return { lines: [...way(middle), ...(d.s.k === 'arrow' ? way((s) => [s.x1, s.y1]) : [])].filter((l) => l.length > 1), stops };
}

/** The points that were saved, if they can be trusted. */
export function readKeys(raw: unknown, k: Shape['k']): Key[] {
  const n = (v: unknown): v is number => Number.isFinite(v), point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(n);
  const out: Key[] = [];
  for (const q of (Array.isArray(raw) ? raw : []) as Key[]) {
    const s = q?.s;
    if (!s || !n(q.t) || ![s.x1, s.y1, s.x2, s.y2].every(n) || ![s.size, s.pad, s.rot].every((v) => v === undefined || n(v))) continue;
    if ((s.tail && !point(s.tail)) || (s.box && !point(s.box)) || (s.bend && !(Array.isArray(s.bend) && s.bend.length === 2 && s.bend.every(point))) || (s.pts && !(Array.isArray(s.pts) && s.pts.every(point)))) continue;
    out.push({ t: Math.round(q.t), s: placeOf({ ...s, id: '', k }), ease: EASES.includes(q.ease) ? q.ease : 'soft' });
  }
  return out.sort((a, b) => a.t - b.t).filter((q, i, l) => !i || q.t > l[i - 1].t);
}
