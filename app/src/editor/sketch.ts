// Lines that look drawn by hand. Every shape has its own randomness from its id, so it does not change from draw to draw.

import type { Point } from './doc';
import { noise, random } from './paper';

type Ctx = CanvasRenderingContext2D;
/** How the hand draws: `seed` chooses its mistakes, `rough` (0 to 1) says how large they are. */
export interface Hand {
  seed: number;
  rough: number;
  unit: number;
}

export function seedOf(id: string): number {
  let n = 7;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return n;
}

/** -1 to 1, without jumps. */
const sway = (u: number, seed: number) => noise(u, seed) * 2 - 1;

function smooth(ctx: Ctx, p: Point[]) {
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
}

/** Two strokes along the points; each strays from them in its own way. */
export function sketchLine(ctx: Ctx, points: Point[], { seed, rough, unit }: Hand, strokes = 2) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const long = at[at.length - 1];
  if (!long) return;
  const far = Math.min(long * 0.1, (0.8 + 10 * rough) * unit), wave = Math.max(12 * unit, Math.min(long / 2, (95 - 45 * rough) * unit));
  const n = Math.max(4, Math.min(160, Math.ceil(long / (9 * unit))));
  for (let pass = 0; pass < strokes; pass++) {
    const own = seed + pass * 401, out: Point[] = [];
    for (let i = 0, j = 1; i <= n; i++) {
      const d = (long * i) / n;
      while (j < at.length - 1 && at[j] < d) j++;
      const [ax, ay] = points[j - 1], [bx, by] = points[j], l = at[j] - at[j - 1] || 1, k = (d - at[j - 1]) / l;
      const off = far * (sway(d / wave, own) * 0.8 + sway(d / (wave * 0.37), own + 31) * 0.3);
      out.push([ax + (bx - ax) * k - ((by - ay) / l) * off, ay + (by - ay) * k + ((bx - ax) / l) * off]);
    }
    smooth(ctx, out);
  }
}

export function sketchRect(ctx: Ctx, x: number, y: number, w: number, h: number, hand: Hand) {
  const c: Point[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], { seed, rough, unit } = hand;
  c.forEach(([ax, ay], i) => {
    // A hand does not stop at the corner.
    const [bx, by] = c[(i + 1) % 4], l = Math.hypot(bx - ax, by - ay) || 1, over = (n: number) => (random(seed + i * 17 + n) * Math.min(l * 0.08, 9 * rough * unit)) / l;
    const a = over(1), b = over(2);
    sketchLine(ctx, [[ax - (bx - ax) * a, ay - (by - ay) * a], [bx + (bx - ax) * b, by + (by - ay) * b]], { ...hand, seed: seed + i * 211 });
  });
}

/** A bit more than two rounds, which do not meet. */
export function sketchEllipse(ctx: Ctx, x: number, y: number, w: number, h: number, { seed, rough, unit }: Hand) {
  const round = 48, start = random(seed) * Math.PI * 2, far = Math.min(Math.min(w, h) * 0.14, (1 + 11 * rough) * unit), out: Point[] = [];
  for (let i = 0; i <= round * 2 + 4; i++) {
    const g = start + (i / round) * Math.PI * 2, d = far * (sway(i / 11, seed + 3) * 0.75 + sway(i / 4.3, seed + 9) * 0.2);
    out.push([x + w / 2 + (w / 2 + d) * Math.cos(g), y + h / 2 + (h / 2 + d) * Math.sin(g)]);
  }
  smooth(ctx, out);
}
