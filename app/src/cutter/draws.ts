// What is drawn on a video, and when each drawing is seen. Like everything in the cutter it is counted in the pictures of
// the recording, so a drawing stays where it was put when something is cut out before it.
import { readShape, type Shape } from '../editor/doc';
import { isText } from '../editor/text';
import type { Part } from '../lib/api';
import { FPS } from '../lib/time';
import { kept, slid } from './cuts';

export interface Drawn {
  s: Shape;
  /** The first picture it is on, and the one after the last. */
  at: Part;
}

/** A new drawing is seen for this long. */
export const LONG = 5 * FPS;
/** It can't be made shorter than this: it could hardly be taken hold of. */
export const SHORT = 3;

/** The tools of the picture editor that can be used on a video. */
const KINDS = ['arrow', 'rect', 'ellipse', 'text', 'bubble', 'step', 'stamp', 'hi', 'pen', 'spot', 'cover'];

/**
 * When a new drawing is seen: from the picture it was drawn on, for five seconds of the finished video. A covering hides
 * all through the video: what it is for may be seen earlier or later too, and nobody would notice that in time.
 */
export function spanOf(k: string, t: number, cuts: Part[], all: number): Part {
  if (k === 'cover') return [0, all];
  let left = LONG, to = all;
  for (const [a, b] of kept(cuts, all, [t, all])) {
    if (b - a >= left) {
      to = a + left;
      break;
    }
    left -= b - a;
    to = b;
  }
  return [Math.max(0, Math.min(t, to - SHORT)), to];
}

export const seenAt = (draws: Drawn[], t: number) => draws.filter(({ at }) => t >= at[0] && t < at[1]);

/** The drawings after those that were seen (`before`) were changed to `after`: some are new, some are gone. */
export function changed(draws: Drawn[], before: Shape[], after: Shape[], span: (s: Shape) => Part): Drawn[] {
  const now = new Map(after.map((s) => [s.id, s])), old = new Set(before.map((s) => s.id)), known = new Set(draws.map((d) => d.s.id));
  const stay = draws.filter((d) => !old.has(d.s.id) || now.has(d.s.id)).map((d) => (now.has(d.s.id) && now.get(d.s.id) !== d.s ? { ...d, s: now.get(d.s.id)! } : d));
  return [...stay, ...after.filter((s) => !known.has(s.id)).map((s) => ({ s, at: span(s) }))];
}

const put = (draws: Drawn[], id: string, at: Part) => draws.map((d) => (d.s.id === id ? { ...d, at } : d));

/** One end of it moved to `t`. */
export function stretched(draws: Drawn[], id: string, side: 0 | 1, t: number, all: number): Drawn[] {
  const d = draws.find((q) => q.s.id === id);
  if (!d) return draws;
  const [a, b] = d.at;
  return put(draws, id, side ? [a, Math.min(all, Math.max(t, a + SHORT))] : [Math.max(0, Math.min(t, b - SHORT)), b]);
}

/** Moved as a whole; see `slid`. */
export function shifted(draws: Drawn[], id: string, by: number, all: number, stops: number[], near: number): Drawn[] {
  const d = draws.find((q) => q.s.id === id);
  return d ? put(draws, id, slid(d.at, by, all, stops, near)) : draws;
}

export const lasting = put;

/** Which row of the time line each is in: those that are seen together are under each other, and there are as few rows as can be. */
export function rows(draws: Drawn[]): Map<string, number> {
  const ends: number[] = [], out = new Map<string, number>();
  for (const { s, at } of [...draws].sort((x, y) => x.at[0] - y.at[0] || y.at[1] - x.at[1])) {
    const free = ends.findIndex((e) => e <= at[0]), i = free < 0 ? ends.length : free;
    ends[i] = at[1];
    out.set(s.id, i);
  }
  return out;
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
    return [{ s: shape, at: [a, b] }];
  });
}
