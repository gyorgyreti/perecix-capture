// Which shape or handle is under the pointer, and what dragging a handle does.

import { bendOf, corners, isBox, type Doc, type Point, type Shape } from './doc';
import { boxOf, curve, drawOrder } from './render';
import { fromBox, isText, textBox, toBox, turnedTo } from './text';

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
  if (isText(s.k)) {
    const [bx, by] = toBox(s, p), { w: bw, h: bh } = textBox(s);
    return bx >= -slack && bx <= bw + slack && by >= -slack && by <= bh + slack;
  }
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

/** These put something down with a click. */
const PLACING = ['text', 'bubble', 'step', 'stamp'];
/**
 * What a click with a drawing tool selects. Numbers and texts are put on pictures and into spotlights, so for the tools that
 * place something those are only the ground.
 */
export function clickedAt(doc: Doc, p: Point, slack: number, tool: string): Shape | null {
  const ground = PLACING.includes(tool) ? ['img', 'spot'] : [];
  return shapeAt({ ...doc, shapes: doc.shapes.filter((s) => !ground.includes(s.k)) }, p, slack);
}

export type Handle = 'a' | 'b' | 'c1' | 'c2' | 'tail' | 'turn' | 'turnLow' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 'e' | 's' | 'w';

/** `by`: how far outside of a text's box they are, so that they don't cover the letters. */
export function handles(s: Shape, by = 0): [Handle, Point][] {
  const [x, y, w, h] = boxOf(s);
  if (s.k === 'arrow') return [['c1', bendOf(s)[0]], ['c2', bendOf(s)[1]], ['a', [s.x1, s.y1]], ['b', [s.x2, s.y2]]];
  if (isText(s.k)) {
    const at = (h: Handle, a: number, b: number): [Handle, Point] => [h, fromBox(s, [a, b])], r = w + by, u = h + by;
    const all = [at('n', w / 2, -by), at('e', r, h / 2), at('s', w / 2, u), at('w', -by, h / 2), at('nw', -by, -by), at('ne', r, -by), at('se', r, u), at('sw', -by, u)];
    return [...all, ...(s.k === 'text' ? [at('turn', w / 2, -4 * by), at('turnLow', w / 2, h + 4 * by)] : [['tail', s.tail ?? [x + w / 2, y + h * 1.8]] as [Handle, Point]])];
  }
  if (!isBox(s.k)) return [];
  const four: [Handle, Point][] = [['nw', [x, y]], ['ne', [x + w, y]], ['se', [x + w, y + h]], ['sw', [x, y + h]]];
  if (s.k === 'img' || s.k === 'stamp') return four;
  return [['n', [x + w / 2, y]], ['e', [x + w, y + h / 2]], ['s', [x + w / 2, y + h]], ['w', [x, y + h / 2]], ...four];
}

export const cursorOf = (h: Handle) =>
  (({ a: 'crosshair', b: 'crosshair', c1: 'move', c2: 'move', tail: 'crosshair', turn: 'grab', turnLow: 'grab', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }) as const)[h];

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
  if (isText(s.k)) return h === 'turn' || h === 'turnLow' ? turnText(s, p, h === 'turn' ? 90 : -90, shift) : dragText(s, h, toBox(s, p));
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

/** The sides give the box another width or height, the corners make all of it larger or smaller. */
function dragText(s: Shape, h: Handle, [px, py]: Point): Shape {
  const { w, h: bh } = textBox(s), size = s.size ?? 16, [boxW, boxH] = s.box ?? [0, 0];
  if (h.length === 1) {
    const least = size * (s.k === 'bubble' ? 2.7 : 1) + 2 * (s.pad ?? 0);
    const box: [number, number] = h === 'e' ? [Math.max(least, px), boxH] : h === 'w' ? [Math.max(least, w - px), boxH] : h === 's' ? [boxW, Math.max(1, py)] : [boxW, Math.max(1, bh - py)];
    const n: Shape = { ...s, box }, now = textBox(n);
    // It is not lower than its rows; the side opposite to the dragged one stays where it is.
    if (box[1]) n.box = [box[0], now.h];
    const [x1, y1] = fromBox(s, [h === 'w' ? w - now.w : 0, h === 'n' ? bh - now.h : 0]);
    return { ...n, x1, y1 };
  }
  const west = h.includes('w'), north = h.includes('n'), wide = west ? w - px : px, tall = north ? bh - py : py;
  const k = Math.max(8 / size, Math.min(400 / size, Math.max(wide / w, tall / bh)));
  const [x1, y1] = fromBox(s, [west ? w - w * k : 0, north ? bh - bh * k : 0]);
  return { ...s, x1, y1, size: size * k, ...(s.box && { box: [boxW * k, boxH * k] as [number, number] }), ...(s.pad && { pad: s.pad * k }) };
}

function turnText(s: Shape, p: Point, from: number, shift: boolean): Shape {
  const { w, h } = textBox(s), [cx, cy] = fromBox(s, [w / 2, h / 2]);
  let a = (Math.atan2(p[1] - cy, p[0] - cx) * 180) / Math.PI + from;
  const straight = Math.round(a / 90) * 90;
  if (shift) a = Math.round(a / 15) * 15;
  else if (Math.abs(a - straight) < 3) a = straight;
  return turnedTo(s, a);
}
