// What is drawn on a video, and when each drawing is seen. Like everything in the cutter it is counted in the pictures of
// the recording, so a drawing stays where it was put when something is cut out before it.
import { readShape, type Shape } from '../editor/doc';
import { isText } from '../editor/text';
import type { Part } from '../lib/api';
import { APART, copied, keyNear, lookAt, movedTo, plain, readKeys, samePlace, tidy, without, type Coming, type Key, LASTS } from './motion';

export interface Drawn {
  s: Shape;
  /** Where it appears, and the picture after the last one it is on: at first that is the end of the video. */
  at: Part;
  /** It moves: where it is and how large at these pictures, the first of them where it appears. Those after it has disappeared are kept. See `motion.ts`. */
  keys?: Key[];
  /** How it appears and disappears; without them it is at once. A covering always is: while it is faint, what it hides could be read. */
  in?: Coming;
  out?: 'fade';
  /** For how many pictures; see `lasts`. */
  inFor?: number;
  outFor?: number;
  /** After its last point it stays there until it disappears. Drawings of 1.3 do not have this: they go on towards the point behind their end. */
  stay?: true;
}

/** It is seen at least this long. */
export const SHORT = 3;

/** It appears or disappears for at most this many pictures. */
export const LONGEST = 300;

/** The tools of the picture editor that can be used on a video. */
const KINDS = ['arrow', 'rect', 'ellipse', 'text', 'bubble', 'step', 'stamp', 'hi', 'pen', 'spot', 'cover'];

/** A new drawing: it appears on the picture it was drawn on, and stays until the end. */
export function fresh(s: Shape, t: number, all: number): Drawn {
  return { s: plain(s), at: [Math.max(0, Math.min(t, all - SHORT)), all], ...(s.k !== 'cover' && { in: 'fade', inFor: LASTS }) };
}

export const seenAt = (draws: Drawn[], t: number) => draws.filter(({ at }) => t >= at[0] && t < at[1]);

/**
 * The drawings after those that were seen on the picture `t` (`before`) were changed to `after`: some are new, some are gone.
 * One that was moved has its new place only there, everything else of it changes all along.
 */
export function changed(draws: Drawn[], before: Shape[], after: Shape[], t: number, made: (s: Shape) => Drawn): Drawn[] {
  const now = new Map(after.map((s) => [s.id, s])), old = new Map(before.map((s) => [s.id, s])), known = new Set(draws.map((d) => d.s.id));
  const stay = draws.filter((d) => !old.has(d.s.id) || now.has(d.s.id)).map((d) => {
    const s = now.get(d.s.id), was = old.get(d.s.id);
    if (!s || s === (was ?? d.s)) return d;
    return was && samePlace(was, s) ? { ...d, s: plain(s) } : movedTo(d, t, plain(s));
  });
  return [...stay, ...after.filter((s) => !known.has(s.id)).map(made)];
}

/** A copy of `from`, which is seen on the picture `t`: it is there as long, and moves the same way. */
export function copyOf(from: Drawn, s: Shape, t: number): Drawn {
  return { ...from, s: plain(s), ...(from.keys && { keys: copied(from.keys, lookAt(from, t), s) }) };
}

export const swapped = (draws: Drawn[], id: string, f: (d: Drawn) => Drawn) => draws.map((d) => (d.s.id === id ? f(d) : d));

// ---- Its points

/** Where it appears, where it disappears, or which one of `keys` (never the first, that is where it appears). */
export type Which = 'in' | 'out' | number;
export interface Stop {
  which: Which;
  t: number;
}

/** Its points in their order. It disappears after the picture that has the last one, so there it can still be seen. The points behind that are not among them. */
export function stops(d: Drawn, all: number): Stop[] {
  const [a, b] = d.at, out = b < all;
  const places = (d.keys ?? []).flatMap((k, i): Stop[] => (i && k.t < b - Number(out) ? [{ which: i, t: k.t }] : []));
  return [{ which: 'in', t: a }, ...places, { which: 'out', t: b - 1 }];
}

/** The points behind its end: they count again if it disappears later. */
export const behind = (d: Drawn, all: number): number[] => (d.keys ?? []).flatMap((k, i) => (i && d.at[1] < all && k.t >= d.at[1] - 1 ? [i] : []));

/** The point is moved in time: between its neighbours, only its end goes over the others. */
export function repointed(d: Drawn, which: Which, t: number, all: number): Drawn {
  const [a, b] = d.at, { keys } = d, within = (from: number, to: number) => Math.max(from, Math.min(to, Math.round(t)));
  if (which === 'out') {
    const { out, outFor, ...rest } = d, to = within(a + SHORT - 1, all - 1) + 1;
    if (to === b) return d;
    // At the end of the video there is nothing to see of it, unless that was wished there.
    if (to === all) return { ...rest, at: [a, all] };
    return { ...rest, at: [a, to], ...(keys && { stay: true }), ...(out ? { out, outFor } : b === all && d.s.k !== 'cover' && { out: 'fade', outFor: LASTS }) };
  }
  if (which === 'in') {
    const to = within(0, Math.min(b - SHORT, keys ? keys[1].t - APART : all));
    return { ...d, at: [to, b], ...(keys && { keys: [{ ...keys[0], t: to }, ...keys.slice(1)] }) };
  }
  const from = keys![which - 1].t + APART, to = Math.min(b - (b < all ? 2 : 1), (keys![which + 1]?.t ?? Infinity) - APART);
  return from > to ? d : { ...d, keys: keys!.map((k, i) => (i === which ? { ...k, t: within(from, to) } : k)) };
}

/** A point at `t` where it is at that time anyway; `null` if there is one so near. */
export function pointAt(d: Drawn, t: number): Drawn | null {
  if (t - d.at[0] < APART || t >= d.at[1] - 1 || (d.keys && keyNear(d.keys, t) >= 0)) return null;
  return movedTo(d, t, plain(lookAt(d, t)));
}

/** Without this point. Where it appears can't be taken away, and without its end it is seen until that of the video. */
export function unpointed(d: Drawn, which: Which, all: number): Drawn {
  return which === 'in' ? d : which === 'out' ? repointed(d, 'out', all, all) : without(d, which);
}

/** Is there a text with nothing in it? */
export const blank = (draws: Drawn[]) => draws.some(({ s }) => isText(s.k) && !s.t?.trim());

/** What was saved, if it can be trusted. */
export function readDraws(raw: unknown, all: number): Drawn[] {
  const n = (v: unknown): v is number => Number.isFinite(v), ids = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((d): Drawn[] => {
    const s = d?.s as Shape | undefined, at = d?.at;
    if (!s || typeof s.id !== 'string' || ids.has(s.id) || ![s.x1, s.y1, s.x2, s.y2].every(n) || !Array.isArray(at) || !n(at[0]) || !n(at[1])) return [];
    const shape = readShape(s), a = Math.max(0, Math.round(at[0])), b = Math.min(all, Math.round(at[1]));
    if (!KINDS.includes(shape.k) || b <= a || blank([{ s: shape, at: [a, b] }])) return [];
    ids.add(s.id);
    const keys = readKeys(d.keys, shape.k), hides = shape.k === 'cover', long = (v: unknown) => (n(v) ? Math.max(1, Math.min(LONGEST, Math.round(v))) : undefined);
    const comes = !hides && (d.in === 'fade' || (d.in === 'draw' && shape.k === 'arrow')), goes = !hides && d.out === 'fade', inFor = long(d.inFor), outFor = long(d.outFor);
    return [tidy({ s: shape, at: [a, b], keys, ...(comes && { in: d.in, ...(inFor && { inFor }) }), ...(goes && { out: 'fade', ...(outFor && { outFor }) }), ...(keys.length > 1 && d.stay === true && { stay: true }) })];
  });
}
