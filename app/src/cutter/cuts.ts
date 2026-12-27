// What is cut out of a video. Everything is counted in pictures (30 in a second), so a cut is exactly where it was put. A
// part is [its first picture, the one after its last].
import type { Part } from '../lib/api';
import { readDraws, type Drawn } from './draws';

export interface Cuts {
  cuts: Part[];
  /** Where it was split, without taking anything out. */
  splits: number[];
  /** What is drawn on it, the lowest first. */
  draws: Drawn[];
}

/** The finished video is at least this long. */
export const LEAST = 3;

/** Sorted, inside the video, and those that touch are one. */
export function merged(cuts: Part[], all: number): Part[] {
  const out: Part[] = [];
  for (const [a, b] of cuts.map(([a, b]): Part => [Math.max(0, Math.round(a)), Math.min(all, Math.round(b))]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last: Part | undefined = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const cutAt = (cuts: Part[], t: number) => cuts.findIndex(([a, b]) => t >= a && t < b);

/** The parts of the finished video. */
export function kept(cuts: Part[], all: number, only: Part | null = null): Part[] {
  const out: Part[] = [], [from, to] = only ?? [0, all];
  let at = from;
  for (const [a, b] of cuts) {
    if (a >= to) break;
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out;
}

export const length = (parts: Part[]) => parts.reduce((n, [a, b]) => n + b - a, 0);

/** The first and the last end of the finished video. */
export function ends(cuts: Part[], all: number): Part {
  const first: Part | undefined = cuts[0], last: Part | undefined = cuts[cuts.length - 1];
  return [first && first[0] <= 0 ? first[1] : 0, last && last[1] >= all ? last[0] : all];
}

/** `null` if hardly anything would stay. */
export function take(c: Cuts, part: Part, all: number): Cuts | null {
  const cuts = merged([...c.cuts, part], all);
  return all - length(cuts) < LEAST ? null : { ...c, cuts, splits: c.splits.filter((s) => s < part[0] || s > part[1]) };
}

/** The beginning or the end moved to `t`. The cuts it goes over become one with it, and come back if it is taken back. */
export function trimmed(c: Cuts, side: 'start' | 'end', t: number, all: number): { cuts: Part[]; at: number } {
  const [a, b] = ends(c.cuts, all);
  if (side === 'start') {
    const at = Math.min(Math.max(0, t), b - LEAST);
    return { at, cuts: merged([...c.cuts.filter((x) => x[0] > 0 && x[1] > at), [0, at]], all) };
  }
  const at = Math.max(Math.min(all, t), a + LEAST);
  return { at, cuts: merged([...c.cuts.filter((x) => x[1] < all && x[0] < at), [at, all]], all) };
}

/** One side of a cut moved to `t`. */
export function moved(c: Cuts, which: Part, side: 0 | 1, t: number, all: number): { cuts: Part[]; at: number } {
  const at = Math.min(Math.max(0, side ? Math.max(t, which[0] + 1) : Math.min(t, which[1] - 1)), all), next: Part = side ? [which[0], at] : [at, which[1]];
  const cuts = merged([...c.cuts.filter((x) => x !== which), next], all);
  return all - length(cuts) < LEAST ? { cuts: c.cuts, at: which[side] } : { cuts, at };
}

/** A part moved by `by`, as long as it was, inside the video. Either end stops at a place of `stops` that is nearer than `near`. */
export function slid([a, b]: Part, by: number, all: number, stops: number[], near: number): Part {
  let step = by, d = near;
  for (const s of stops) for (const end of [a, b]) if (Math.abs(s - end - by) < d) [step, d] = [s - end, Math.abs(s - end - by)];
  const at = Math.round(Math.max(0, Math.min(all - (b - a), a + step)));
  return [at, at + b - a];
}

/** Between the two nearest splits, cuts or ends; nothing if none of the two is a split. */
export function piece(c: Cuts, t: number, all: number): Part | null {
  const at = [...c.splits, ...c.cuts.flat(), 0, all], a = Math.max(...at.filter((x) => x <= t)), b = Math.min(...at.filter((x) => x > t));
  return c.splits.includes(a) || c.splits.includes(b) ? [a, b] : null;
}

export function split(c: Cuts, t: number, all: number): Cuts | null {
  return t <= 0 || t >= all || cutAt(c.cuts, t) >= 0 || c.splits.includes(t) ? null : { ...c, splits: [...c.splits, t].sort((a, b) => a - b) };
}

/** What was saved, if it can be trusted. */
export function readCuts(doc: unknown, all: number): Cuts {
  const d = (doc ?? {}) as Partial<Cuts>, whole = (n: unknown): n is number => Number.isFinite(n);
  const cuts = merged((Array.isArray(d.cuts) ? d.cuts : []).filter((c) => Array.isArray(c) && whole(c[0]) && whole(c[1])), all);
  const splits = (Array.isArray(d.splits) ? d.splits : []).filter((s) => whole(s) && s > 0 && s < all && cutAt(cuts, s) < 0);
  const draws = readDraws(d.draws, all);
  return all - length(cuts) < LEAST ? { cuts: [], splits: [], draws } : { cuts, splits, draws };
}
