// The geometry of selecting an area, in whole pixels.
import type { Box } from '../lib/api';

export type Grip = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type Point = [number, number];

export const inside = (r: Box, [x, y]: Point) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

/** The handle under the pointer: a corner first, then an edge. */
export function hit(r: Box, [x, y]: Point, near: number): Grip | null {
  if (x < r.x - near || y < r.y - near || x > r.x + r.w + near || y > r.y + r.h + near) return null;
  const close = (a: number, b: number) => Math.abs(a - b) <= near;
  const v = close(y, r.y) ? 'n' : close(y, r.y + r.h) ? 's' : '', h = close(x, r.x) ? 'w' : close(x, r.x + r.w) ? 'e' : '';
  return ((v + h) as Grip) || null;
}

/** From where the button went down to the pointer; a square with Shift. */
export function spanned(a: Point, b: Point, square = false): Box {
  let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  if (square) {
    const n = Math.min(Math.abs(dx), Math.abs(dy));
    [dx, dy] = [dx < 0 ? -n : n, dy < 0 ? -n : n];
  }
  const x = Math.floor(Math.min(a[0], a[0] + dx)), y = Math.floor(Math.min(a[1], a[1] + dy));
  return { x, y, w: Math.ceil(Math.max(a[0], a[0] + dx)) - x, h: Math.ceil(Math.max(a[1], a[1] + dy)) - y };
}

/** Dragging a handle over the opposite edge turns the box over. */
export function resized(r: Box, grip: Grip, dx: number, dy: number): Box {
  let [l, t, rt, b] = [r.x, r.y, r.x + r.w, r.y + r.h];
  if (grip.includes('w')) l += dx;
  if (grip.includes('e')) rt += dx;
  if (grip.includes('n')) t += dy;
  if (grip.includes('s')) b += dy;
  const x = Math.round(Math.min(l, rt)), y = Math.round(Math.min(t, b));
  return { x, y, w: Math.max(1, Math.round(Math.max(l, rt)) - x), h: Math.max(1, Math.round(Math.max(t, b)) - y) };
}

/** Kept on the screen: cut at its edge, or pushed back whole. */
export function clamped(r: Box, w: number, h: number, whole = false): Box {
  if (whole) return { ...r, x: Math.max(0, Math.min(r.x, w - r.w)), y: Math.max(0, Math.min(r.y, h - r.h)) };
  const x = Math.max(0, r.x), y = Math.max(0, r.y);
  return { x, y, w: Math.min(w, r.x + r.w) - x, h: Math.min(h, r.y + r.h) - y };
}
