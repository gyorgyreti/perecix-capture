// The outline of a piece of the picture: straight, torn, wavy or saw-toothed edges and rounded corners.
// The same picture always gets the same edge, so a saved picture looks like the one on the screen.

import type { EdgeStyle, Side } from './doc';

export interface Edge {
  st: EdgeStyle;
  /** Depth. */
  z: number;
  /** Which random line it follows. */
  seed: number;
  /** Where it starts on the original, so that the two edges of a taken out band fit together. */
  at: number;
  flip?: boolean;
}
export type Edges = Partial<Record<Side, Edge | null>>;

export const shaped = (e?: Edge | null) => !!e && e.st !== 'straight' && e.st !== 'fade';

export function random(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export function noise(u: number, seed: number): number {
  const i = Math.floor(u), f = u - i, k = f * f * (3 - 2 * f);
  return random(i + seed * 57) * (1 - k) + random(i + 1 + seed * 57) * k;
}

/** How deep the edge is at `u`; `unit` is the size of a screen point. */
function depth(e: Edge | null | undefined, u: number, unit: number): number {
  if (!e || !shaped(e)) return 0;
  const { st, z, seed } = e, v = u + e.at;
  let d = 0;
  if (st === 'wave') d = (0.5 - 0.5 * Math.cos((2 * Math.PI * v) / (z * 3.4))) * z;
  if (st === 'saw') d = (1 - Math.abs(2 * ((((v / (z * 1.5)) % 1) + 1) % 1) - 1)) * z;
  if (st === 'torn') d = (noise(v / (60 * unit), seed) * 0.55 + noise(v / (19 * unit), seed + 1) * 0.3 + noise(v / (5 * unit), seed + 2) * 0.15) * z;
  return e.flip ? z - d : d;
}

/**
 * The outline's points, clockwise from the top left corner. `rim`: the inner line of a torn edge, where the picture ends
 * and the white of the paper begins. `radius`: top left, top right, bottom right, bottom left.
 */
export function outline(w: number, h: number, edges: Edges, radius: number[] = [0, 0, 0, 0], unit = 1, rim = false): [number, number][] {
  const f = (side: Side, i: number) => (u: number) => {
    const e = edges[side];
    return depth(e, u, unit) + (rim && e?.st === 'torn' ? (1.6 + 4.4 * noise((u + e.at) / (11 * unit), 40 + i)) * unit : 0);
  };
  const T = f('t', 0), R = f('r', 1), B = f('b', 2), L = f('l', 3), big = Math.min(w, h) / 2;
  const round = (i: number, a: Side, b: Side) => (shaped(edges[a]) || shaped(edges[b]) ? 0 : Math.min(radius[i], big));
  const c = [round(0, 't', 'l'), round(1, 't', 'r'), round(2, 'b', 'r'), round(3, 'b', 'l')];
  const P: [number, number][] = [];
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const arc = (i: number, x: number, y: number, from: number) => {
    if (!c[i]) return;
    for (let n = 0; n <= 16; n++) {
      const g = ((from + (n * 90) / 16) * Math.PI) / 180;
      P.push([x + c[i] * Math.cos(g), y + c[i] * Math.sin(g)]);
    }
  };
  const steps = (n: number, side: Side) => {
    const e = edges[side], step = !shaped(e) ? n : e!.st === 'saw' ? e!.z * 0.75 : 3 * unit, l: number[] = [];
    if (!shaped(e)) return [0, n];
    // A saw's points have to fall on its teeth, wherever the piece starts.
    const first = e!.st === 'saw' ? (step - (((e!.at % step) + step) % step)) % step : 0;
    if (first > 0) l.push(0);
    for (let u = first; u < n; u += step) l.push(u);
    l.push(n);
    return l;
  };
  for (const x of steps(w, 't')) P.push([clamp(x, c[0] || L(0), w - (c[1] || R(0))), T(x)]);
  arc(1, w - c[1], c[1], -90);
  for (const y of steps(h, 'r')) P.push([w - R(y), clamp(y, c[1] || T(w), h - (c[2] || B(w)))]);
  arc(2, w - c[2], h - c[2], 0);
  for (const x of steps(w, 'b').reverse()) P.push([clamp(x, c[3] || L(h), w - (c[2] || R(h))), h - B(x)]);
  arc(3, c[3], h - c[3], 90);
  for (const y of steps(h, 'l').reverse()) P.push([L(y), clamp(y, c[0] || T(0), h - (c[3] || B(0)))]);
  arc(0, c[0], c[0], 180);
  return P;
}

export function trace(ctx: CanvasRenderingContext2D, points: [number, number][], close = true) {
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
}
