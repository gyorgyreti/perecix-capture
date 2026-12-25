// Texts and the texts of bubbles: how they are broken into rows, how large their box is, and how they are drawn.
//
// A text has a box of its own size, until a side of the box is dragged: from then on it is broken to that width. It turns
// around its top left corner, so while it is written it does not wander; everything else here counts in the box's own
// directions, from that corner.

import type { Point, Rect, Shape } from './doc';

type Ctx = CanvasRenderingContext2D;
export const FONT = "'Segoe UI Variable Text', 'Segoe UI', -apple-system, BlinkMacSystemFont, Inter, system-ui, 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
export const LINE_HEIGHT = 1.25;

export const isText = (k: string): k is 'text' | 'bubble' => k === 'text' || k === 'bubble';
export const isLight = (c = '#000000', from = 165) => {
  const n = parseInt(c.slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > from;
};
export const inkOn = (c?: string) => (isLight(c) ? '#141414' : '#ffffff');

const sizeOf = (s: Shape) => s.size ?? 16;
const weightOf = (s: Shape) => (s.bold === false ? 400 : s.k === 'bubble' ? 600 : 700);
export const familyOf = (name?: string) => (name ? `"${name.replace(/["\\]/g, '')}", ${FONT}` : FONT);
/** As CSS and the canvas want it; `line`: with the height of the rows (only for CSS). */
export const fontOf = (s: Shape, line = '') => `${s.italic ? 'italic ' : ''}${weightOf(s)} ${sizeOf(s)}px${line} ${familyOf(s.font)}`;

/** The outline of a text or a bubble. A text has a thin one in the opposite colour, so that it is readable on any picture. */
export const lineOf = (s: Shape) => s.line ?? { on: s.k === 'text', c: '', w: 8 };

/**
 * The rows of a paragraph that is wider than its box. They are broken where the field it is written in does it too: after
 * spaces, hyphens and the question mark of an address, and inside a word only if it does not fit into a row alone.
 */
export function wrap(text: string, width: number, measure: (t: string) => number): string[] {
  const rows: string[] = [];
  let row = '';
  const fits = (t: string) => measure(t) <= width + 0.01;
  for (const part of text.match(/\s+|(?:[^\s?-]|-(?![^\s\d-])|\?(?![\p{L}\p{N}]))+[-?]?|[-?]/gu) ?? []) {
    // Spaces hang over the end of the row.
    if (/^\s/.test(part) || fits(row + part)) {
      row += part;
      continue;
    }
    if (row) rows.push(row.trimEnd());
    row = part;
    while (!fits(row)) {
      const letters = [...row];
      let n = letters.length - 1;
      while (n > 1 && !fits(letters.slice(0, n).join(''))) n--;
      if (n < 1) break;
      rows.push(letters.slice(0, n).join(''));
      row = letters.slice(n).join('');
    }
  }
  return [...rows, row];
}

export interface TextBox {
  /** Size of the whole box. */
  w: number;
  h: number;
  /** Where the rows are in it. */
  x: number;
  y: number;
  width: number;
  rows: { t: string; x: number; w: number }[];
  /** The rows stand on this line, from the top of each. */
  base: number;
}

let ruler: Ctx | null = null;
const known = new WeakMap<Shape, TextBox>();

export function textBox(s: Shape): TextBox {
  const had = known.get(s);
  if (had) return had;
  ruler ??= document.createElement('canvas').getContext('2d')!;
  const m = ruler, size = sizeOf(s), bubble = s.k === 'bubble', pad = s.pad ?? 0, px = pad + (bubble ? size * 0.85 : 0), py = pad + (bubble ? size * 0.5 : 0);
  m.font = fontOf(s);
  m.textRendering = 'geometricPrecision';
  const measure = (t: string) => m.measureText(t).width, [bw, bh] = s.box ?? [0, 0];
  const inner = bw ? Math.max(size, bw - 2 * px) : 0;
  const rows = (s.t ?? '').split('\n').flatMap((p) => (inner ? wrap(p, inner, measure) : [p])).map((t) => ({ t, x: 0, w: measure(t) }));
  const width = inner || Math.max(size * 0.5, ...rows.map((r) => r.w)), tall = rows.length * size * LINE_HEIGHT, h = Math.max(bh, tall + 2 * py);
  for (const r of rows) r.x = Math.max(0, width - r.w) * { left: 0, center: 0.5, right: 1 }[s.align ?? 'left'];
  const up = m.measureText('x'), rise = up.fontBoundingBoxAscent, fall = up.fontBoundingBoxDescent;
  const y = py + (h - 2 * py - tall) * { top: 0, middle: 0.5, bottom: 1 }[s.valign ?? (bubble ? 'middle' : 'top')];
  const box = { w: width + 2 * px, h, x: px, y, width, rows, base: (size * LINE_HEIGHT - rise - fall) / 2 + rise };
  known.set(s, box);
  return box;
}

// ---- Turning

const turned = ([x, y]: Point, deg: number): Point => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
};
/** A point of the picture as the box sees it, and back. */
export const toBox = (s: Shape, p: Point): Point => turned([p[0] - s.x1, p[1] - s.y1], -(s.rot ?? 0));
export function fromBox(s: Shape, p: Point): Point {
  const [x, y] = turned(p, s.rot ?? 0);
  return [s.x1 + x, s.y1 + y];
}
export const cornersOf = (s: Shape, by = 0): Point[] => {
  const { w, h } = textBox(s);
  return ([[-by, -by], [w + by, -by], [w + by, h + by], [-by, h + by]] as Point[]).map((p) => fromBox(s, p));
};
export function boundsOf(s: Shape): Rect {
  const p = cornersOf(s), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}

/** Turned around its middle. */
export function turnedTo(s: Shape, deg: number): Shape {
  const { w, h } = textBox(s), [cx, cy] = fromBox(s, [w / 2, h / 2]), rot = Math.round((((deg + 180) % 360) + 360) % 360 - 180);
  const [x, y] = turned([w / 2, h / 2], rot), { rot: _, ...rest } = s, n: Shape = { ...rest, x1: cx - x, y1: cy - y };
  return rot ? { ...n, rot } : n;
}

// ---- Drawing

/** The letters, from the box's corner. `edge`: their outline, or null. */
export function drawLetters(ctx: Ctx, s: Shape, color: string, edge: { c: string; w: number } | null) {
  const b = textBox(s), size = sizeOf(s), thick = Math.max(1, size * (s.bold === false ? 0.055 : 0.08));
  ctx.font = fontOf(s);
  ctx.textRendering = 'geometricPrecision';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const each = (f: (t: string, x: number, y: number, w: number) => void) => b.rows.forEach((r, i) => r.t && f(r.t, b.x + r.x, b.y + i * size * LINE_HEIGHT + b.base, r.w));
  if (edge) {
    ctx.strokeStyle = edge.c;
    ctx.lineWidth = edge.w * 2;
    each((t, x, y, w) => {
      ctx.strokeText(t, x, y);
      if (s.under) ctx.strokeRect(x, y + size * 0.12, w, thick);
    });
  }
  ctx.fillStyle = color;
  each((t, x, y, w) => {
    ctx.fillText(t, x, y);
    if (s.under) ctx.fillRect(x, y + size * 0.12, w, thick);
  });
}
