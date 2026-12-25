// Which shape or handle is under the pointer, and what dragging a handle does.

import { bendOf, corners, isBox, type Doc, type Point, type Shape } from './doc';
import { boxOf, curve, drawOrder } from './render';

function toSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, k = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
}
const toPath = (p: Point, l: Point[]) => {
  let d = Infinity;
  for (let i = 0; i < l.length; i++) d = Math.min(d, toSegment(p, l[Math.max(0, i - 1)], l[i]));
  return d;
};

export function hits(s: Shape, p: Point, slack: number): boolean {
  const [x, y, w, h] = boxOf(s), inside = p[0] >= x - slack && p[0] <= x + w + slack && p[1] >= y - slack && p[1] <= y + h + slack;
  const near = slack + (s.w ?? 0) / 2;
  if (s.k === 'arrow') return toPath(p, curve(s)) <= near;
  if (s.k === 'pen') return toPath(p, s.pts ?? []) <= near;
  if (s.k === 'step') return Math.hypot(p[0] - s.x1, p[1] - s.y1) <= (s.size ?? 15) + slack;
  if (s.k === 'rect') return inside && !(p[0] > x + near && p[0] < x + w - near && p[1] > y + near && p[1] < y + h - near);
  if (s.k === 'ellipse') {
    if (!inside) return false;
    const pts: Point[] = [];
    for (let i = 0; i <= 48; i++) pts.push([x + w / 2 + (w / 2) * Math.cos((i / 24) * Math.PI), y + h / 2 + (h / 2) * Math.sin((i / 24) * Math.PI)]);
    return toPath(p, pts) <= near;
  }
  if (s.clip && s.k === 'img') return inside && p[0] >= s.clip[0] && p[0] <= s.clip[0] + s.clip[2] && p[1] >= s.clip[1] && p[1] <= s.clip[1] + s.clip[3];
  return inside;
}

export function shapeAt(doc: Doc, p: Point, slack: number): Shape | null {
  return drawOrder(doc).reverse().find((s) => hits(s, p, slack)) ?? null;
}

export type Handle = 'a' | 'b' | 'c1' | 'c2' | 'tail' | 'size' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 'e' | 's' | 'w';

export function handles(s: Shape): [Handle, Point][] {
  const [x, y, w, h] = boxOf(s);
  if (s.k === 'arrow') return [['c1', bendOf(s)[0]], ['c2', bendOf(s)[1]], ['a', [s.x1, s.y1]], ['b', [s.x2, s.y2]]];
  if (s.k === 'text') return [['size', [x + w, y + h]]];
  if (s.k === 'bubble') return [['size', [x + w, y + h]], ['tail', s.tail ?? [x + w / 2, y + h * 1.8]]];
  if (!isBox(s.k)) return [];
  const four: [Handle, Point][] = [['nw', [x, y]], ['ne', [x + w, y]], ['se', [x + w, y + h]], ['sw', [x, y + h]]];
  if (s.k === 'img' || s.k === 'stamp') return four;
  return [['n', [x + w / 2, y]], ['e', [x + w, y + h / 2]], ['s', [x + w / 2, y + h]], ['w', [x, y + h / 2]], ...four];
}

export const cursorOf = (h: Handle) =>
  (({ a: 'crosshair', b: 'crosshair', c1: 'move', c2: 'move', tail: 'crosshair', size: 'nwse-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }) as const)[h];

/** The end of a line or a box, held to straight angles or to a square while Shift is down. */
export function straightened(k: string, [ax, ay]: Point, [x, y]: Point): Point {
  const dx = x - ax, dy = y - ay;
  if (k === 'arrow') {
    const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy);
    return [ax + l * Math.cos(a), ay + l * Math.sin(a)];
  }
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return [ax + m * (dx < 0 ? -1 : 1), ay + m * (dy < 0 ? -1 : 1)];
}

export function dragHandle(s: Shape, h: Handle, p: Point, shift: boolean): Shape {
  if (h === 'a' || h === 'b') {
    const other: Point = h === 'a' ? [s.x2, s.y2] : [s.x1, s.y1], q = shift ? straightened(s.k, other, p) : p;
    // The points that bend it stay where they are.
    return h === 'a' ? { ...s, x1: q[0], y1: q[1] } : { ...s, x2: q[0], y2: q[1] };
  }
  if (h === 'c1' || h === 'c2') {
    const [c, d] = bendOf(s), bend: [Point, Point] = h === 'c1' ? [p, d] : [c, p], l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    // Close to the straight line it snaps back to it.
    if (bend.every((q) => toSegment(q, [s.x1, s.y1], [s.x2, s.y2]) < Math.max(2, l * 0.012))) {
      const { bend: _, ...straight } = s;
      return straight;
    }
    return { ...s, bend };
  }
  if (h === 'tail') return { ...s, tail: p };
  if (h === 'size') {
    const [x, y, w, bh] = boxOf(s), k = Math.max((p[0] - x) / w, (p[1] - y) / bh);
    return { ...s, size: Math.max(8, Math.min(400, (s.size ?? 16) * k)) };
  }
  const [x, y, w, bh] = corners(s);
  let l = x, t = y, r = x + w, b = y + bh;
  if (h.includes('w')) l = p[0];
  if (h.includes('e')) r = p[0];
  if (h.includes('n')) t = p[1];
  if (h === 's' || h === 'sw' || h === 'se') b = p[1];
  if ((s.k === 'img' || s.k === 'stamp') !== shift && h.length === 2 && w && bh) {
    // Keeps the proportions, from the opposite corner.
    const k = Math.max(0.02, Math.max(Math.abs(r - l) / w, Math.abs(b - t) / bh)), nw = w * k, nh = bh * k;
    if (h.includes('w')) l = r - nw; else r = l + nw;
    if (h.includes('n')) t = b - nh; else b = t + nh;
  }
  const n: Shape = { ...s, x1: Math.min(l, r), y1: Math.min(t, b), x2: Math.max(l, r), y2: Math.max(t, b) };
  if (s.clip && w && bh) {
    // The part of it that a crop has hidden is not uncovered by resizing.
    const kx = (n.x2 - n.x1) / w, ky = (n.y2 - n.y1) / bh;
    n.clip = [n.x1 + (s.clip[0] - x) * kx, n.y1 + (s.clip[1] - y) * ky, s.clip[2] * kx, s.clip[3] * ky];
  }
  return n;
}
