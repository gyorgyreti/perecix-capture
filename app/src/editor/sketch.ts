// Lines that look drawn by hand. Every shape has its own randomness from its id, so it does not change from draw to draw.

import type { Point } from './doc';
import { random } from './paper';

export function seedOf(id: string): number {
  let n = 7;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return n;
}

/** Two slightly different strokes through the points. */
export function sketchLine(ctx: CanvasRenderingContext2D, points: Point[], seed: number, unit: number) {
  for (let pass = 0; pass < 2; pass++) {
    const off = (i: number, len: number) => (random(seed + pass * 101 + i * 13) - 0.5) * Math.min(7 * unit, 1.8 * unit + len * 0.024);
    points.forEach(([x, y], i) => {
      const [px, py] = points[Math.max(0, i - 1)], len = Math.hypot(x - px, y - py);
      if (!i) return ctx.moveTo(x + off(1, 40), y + off(2, 40));
      const mx = (px + x) / 2 + off(i * 5 + 3, len) * 1.6, my = (py + y) / 2 + off(i * 5 + 4, len) * 1.6;
      ctx.quadraticCurveTo(mx, my, x + off(i * 5 + 5, 40), y + off(i * 5 + 6, 40));
    });
  }
}

export function sketchRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, unit: number) {
  const c: Point[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  c.forEach((p, i) => sketchLine(ctx, [p, c[(i + 1) % 4]], seed + i * 211, unit));
}

export function sketchEllipse(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, unit: number) {
  const n = 40, start = random(seed) * Math.PI * 2, wobble = Math.min(6 * unit, 1.5 * unit + (w + h) * 0.012);
  for (let i = 0; i <= n * 2 + 3; i++) {
    const g = start + (i / n) * Math.PI * 2, d = (random(seed + Math.floor(i / 5)) * (1 - (i % 5) / 5) + random(seed + Math.floor(i / 5) + 1) * ((i % 5) / 5) - 0.5) * wobble;
    const px = x + w / 2 + (w / 2 + d) * Math.cos(g), py = y + h / 2 + (h / 2 + d) * Math.sin(g);
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
}
