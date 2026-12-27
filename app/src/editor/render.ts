// Draws a document on a canvas. The screen, the saved file, the PDF's pages and the small previews all come from here, so
// they cannot differ. `ctx.filter` is not used: Safari's engine, which the Mac app runs in, does not know it everywhere.

import {
  BACKS, bendOf, corners, inside, intersect, layout, outlineWidth, ROUGH, SIDES,
  type Doc, type End, type Fx, type Layout, type Point, type Rect, type Shadow, type Shape,
} from './doc';
import { outline, trace, type Edge, type Edges } from './paper';
import { seedOf, sketchEllipse, sketchLine, sketchRect, type Hand } from './sketch';
import { boundsOf, drawLetters, FONT, inkOn, isLight, isText, lineOf, textBox } from './text';

type Ctx = CanvasRenderingContext2D;

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

/** A picture in memory, with its halves: drawing a large one small straight away would be jagged and slow. */
export class Asset {
  readonly image: ImageBitmap | HTMLCanvasElement;
  readonly w: number;
  readonly h: number;
  private halves: (HTMLCanvasElement | ImageBitmap)[];
  constructor(image: ImageBitmap | HTMLCanvasElement) {
    this.image = image;
    this.w = image.width;
    this.h = image.height;
    this.halves = [image];
  }
  /** Has it transparent parts? */
  get clear(): boolean {
    const img = this.at(1000 / Math.max(this.w, this.h, 1000)), [c, ctx] = canvas(img.width, img.height);
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
    return false;
  }
  at(scale: number): HTMLCanvasElement | ImageBitmap {
    let i = 0;
    for (let s = scale; s <= 0.5 && Math.min(this.w, this.h) >> (i + 1) > 8; s *= 2) i++;
    while (this.halves.length <= i) {
      const last = this.halves[this.halves.length - 1], [c, ctx] = canvas(last.width / 2, last.height / 2);
      ctx.drawImage(last, 0, 0, c.width, c.height);
      this.halves.push(c);
    }
    return this.halves[i];
  }
  /** Draws the `from` part of the picture to the `to` place. */
  draw(ctx: Ctx, to: Rect, scale: number, from: Rect = [0, 0, this.w, this.h]) {
    const img = this.at((to[2] / from[2]) * scale), kx = img.width / this.w, ky = img.height / this.h;
    ctx.drawImage(img, from[0] * kx, from[1] * ky, from[2] * kx, from[3] * ky, to[0], to[1], to[2], to[3]);
  }
}
export type Assets = Map<string, Asset>;

/** The box around a shape, in content pixels; that of a text as if it was not turned. */
export function boxOf(s: Shape): Rect {
  const size = s.size ?? 16;
  if (s.k === 'step') return [s.x1 - size, s.y1 - size, size * 2, size * 2];
  if (isText(s.k)) {
    const { w, h } = textBox(s);
    return [s.x1, s.y1, w, h];
  }
  if (s.k === 'pen' && s.pts?.length) {
    const xs = s.pts.map((p) => p[0]), ys = s.pts.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
    return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
  }
  if (s.k === 'arrow' && s.bend) {
    const p = curve(s), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x = Math.min(...xs), y = Math.min(...ys);
    return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
  }
  return corners(s);
}

/** Points of an arrow that may be bent. */
export function curve(s: Shape): Point[] {
  const a: Point = [s.x1, s.y1], b: Point = [s.x2, s.y2];
  if (!s.bend) return [a, b];
  const [c, d] = bendOf(s), out: Point[] = [], n = 48;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    out.push([k[0] * a[0] + k[1] * c[0] + k[2] * d[0] + k[3] * b[0], k[0] * a[1] + k[1] * c[1] + k[2] * d[1] + k[3] * b[1]]);
  }
  return out;
}

export function roundRect(ctx: Ctx | Path2D, x: number, y: number, w: number, h: number, r: number) {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + q, y);
  ctx.arcTo(x + w, y, x + w, y + h, q);
  ctx.arcTo(x + w, y + h, x, y + h, q);
  ctx.arcTo(x, y + h, x, y, q);
  ctx.arcTo(x, y, x + w, y, q);
  ctx.closePath();
}

// ---- Shapes

const pathCache = new Map<string, Path2D>();
const path = (d: string) => {
  let p = pathCache.get(d);
  if (!p) pathCache.set(d, (p = new Path2D(d)));
  return p;
};

export function drawStamp(ctx: Ctx, t: string, x: number, y: number, size: number) {
  const disc: Record<string, [string, string]> = {
    check: ['#1FA971', 'M27 52 43 68 74 34'],
    cross: ['#D43D2A', 'M32 32 68 68M68 32 32 68'],
    question: ['#2563EB', 'M36 39a14 14 0 1 1 20 13c-5 3-6 5-6 10M50 75v.1'],
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.lineCap = ctx.lineJoin = 'round';
  if (disc[t]) {
    ctx.fillStyle = disc[t][0];
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(50, 50, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.lineWidth = 11;
    ctx.stroke(path(disc[t][1]));
  } else if (t === 'warning' || t === 'heart' || t === 'star') {
    const [d, c] = ({
      warning: ['M50 14 92 86H8z', '#F5B301'],
      heart: ['M50 86C18 62 8 46 8 32 8 18 18 10 29 10c9 0 17 5 21 13 4-8 12-13 21-13 11 0 21 8 21 22 0 14-10 30-42 54z', '#D43D2A'],
      star: ['M50 7 63 36 94 39 71 60 78 91 50 75 22 91 29 60 6 39 37 36z', '#F5B301'],
    } as Record<string, [string, string]>)[t];
    ctx.fillStyle = c;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    ctx.stroke(path(d));
    ctx.fill(path(d));
    if (t === 'warning') {
      ctx.strokeStyle = '#141414';
      ctx.lineWidth = 8;
      ctx.stroke(path('M50 42V60M50 74v.1'));
    }
  } else {
    ctx.font = `82px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#141414';
    ctx.fillText(t, 50, 55);
  }
  ctx.restore();
}

/** How much of the line is left out at an end, so that it does not blunt a tip or cross a ring. */
const cutOf = (end: End, w: number, unit: number) => ({ none: 0, dot: 0, arrow: 1.5 * unit + w * 2.4, sharp: 3.2 * unit + w * 2.9, ring: ringOf(w, unit) })[end];
const ringOf = (w: number, unit: number) => 2.5 * unit + w * 1.5;

/** The points without the last `cut` of the way to the last one. */
function shortened(p: Point[], cut: number): Point[] {
  if (!cut) return p;
  const end = p[p.length - 1], kept = p.filter((q) => Math.hypot(q[0] - end[0], q[1] - end[1]) > cut), last = kept[kept.length - 1];
  if (!last) return [];
  const d = Math.hypot(end[0] - last[0], end[1] - last[1]), k = (d - cut) / d;
  return [...kept, [last[0] + (end[0] - last[0]) * k, last[1] + (end[1] - last[1]) * k]];
}

/** The first `part` of it, by its length. */
function begun(p: Point[], part: number): Point[] {
  const long = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
  let left = part * long.reduce((a, b) => a + b, 0);
  const n = long.findIndex((d) => (left -= d) < 0);
  if (n < 0) return p;
  const u = 1 + left / long[n], a = p[n], b = p[n + 1];
  return [...p.slice(0, n + 1), [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]];
}

/** What is at the last of the points. */
function drawEnd(ctx: Ctx, end: End, points: Point[], w: number, unit: number, hand: Hand | null) {
  if (end === 'none') return;
  const [x, y] = points[points.length - 1];
  ctx.save();
  ctx.beginPath();
  if (end === 'dot' || end === 'ring') {
    const r = end === 'dot' ? 1.5 * unit + w * 1.5 : ringOf(w, unit);
    if (hand) sketchEllipse(ctx, x - r, y - r, 2 * r, 2 * r, hand);
    else ctx.arc(x, y, r, 0, Math.PI * 2);
    end === 'dot' ? ctx.fill() : ctx.stroke();
    ctx.restore();
    return;
  }
  // The direction comes from a bit further back, so that the head of a bent arrow does not jump.
  const sharp = end === 'sharp', n = sharp ? 6 * unit + w * 5.4 : 3.1 * unit + w * 4, wide = sharp ? 0.33 : 0.5, back = sharp ? 0.6 : 0.8;
  const from = points.slice(0, -1).reverse().find((p) => Math.hypot(p[0] - x, p[1] - y) >= n * 0.8) ?? points[0];
  const a = Math.atan2(y - from[1], x - from[0]), at = (d: number, l = n): Point => [x - l * Math.cos(a + d), y - l * Math.sin(a + d)];
  if (hand && !sharp) {
    sketchLine(ctx, [at(0.5), [x, y]], hand);
    sketchLine(ctx, [at(-0.5), [x, y]], { ...hand, seed: hand.seed + 5 });
    ctx.stroke();
  } else {
    if (sharp) ctx.lineJoin = 'miter';
    trace(ctx, [at(wide), [x, y], at(-wide), at(0, n * back)]);
    ctx.fill();
    // Softens the corners; a sharp one keeps them.
    ctx.lineWidth = sharp ? 0.01 : w * 0.6;
    if (hand) {
      ctx.lineWidth = w * 0.5;
      for (const d of [wide, -wide]) sketchLine(ctx, [at(d), [x, y]], { ...hand, seed: hand.seed + 9 + d });
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Where a text is seen with its outline and tail. */
function reachOf(s: Shape): Rect {
  const [x, y, w, h] = boundsOf(s), line = lineOf(s), size = s.size ?? 16, more = size * 0.6 + (line.on ? (size * line.w) / 100 : 0), t = s.tail ?? [x, y];
  const l = Math.min(x, t[0]) - more, o = Math.min(y, t[1]) - more;
  return [l, o, Math.max(x + w, t[0]) + more - l, Math.max(y + h, t[1]) + more - o];
}

/** A see-through text, or one with a shadow, is drawn on a sheet of its own first: both are of the whole. */
function drawText(ctx: Ctx, s: Shape, doc: Doc) {
  const shade = s.shade?.on ? s.shade : null, op = s.op ?? 100;
  if (!shade && op >= 100) return drawShape(ctx, s, doc);
  const { a: z, e, f } = ctx.getTransform(), [x, y, w, h] = reachOf(s), far = shade ? (shade.blur * 2 + shade.dist) * doc.unit * z : 0;
  // Only as much of it as can be seen, with its shadow.
  const l = Math.floor(Math.max(-far, x * z + e)), t = Math.floor(Math.max(-far, y * z + f));
  const r = Math.ceil(Math.min(ctx.canvas.width + far, (x + w) * z + e)), b = Math.ceil(Math.min(ctx.canvas.height + far, (y + h) * z + f));
  if (r <= l || b <= t) return;
  const [sheet, c] = canvas(r - l, b - t);
  c.setTransform(z, 0, 0, z, e - l, f - t);
  drawShape(c, s, doc);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = op / 100;
  if (shade) setShadow(ctx, shade, doc.unit, z);
  ctx.drawImage(sheet, l, t);
  ctx.restore();
}

function drawShape(ctx: Ctx, s: Shape, doc: Doc) {
  const [x, y, w, h] = boxOf(s), c = s.c ?? '#D43D2A', u = doc.unit, size = s.size ?? 16;
  const hand: Hand | null = s.hand ? { seed: seedOf(s.id), rough: (s.rough ?? ROUGH) / 100, unit: u } : null;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = c;
  ctx.lineWidth = s.w ?? 4;
  ctx.lineCap = ctx.lineJoin = 'round';
  switch (s.k) {
    case 'arrow': {
      const p = s.part === undefined ? curve(s) : begun(curve(s), s.part), lw = s.w ?? 4, [first, last] = s.ends ?? ['none', 'arrow'];
      // A hand draws an open head, the line goes to its tip.
      const cut = (e: End) => (hand && e === 'arrow' ? 0 : cutOf(e, lw, u));
      const shaft = shortened([...shortened(p, cut(last))].reverse(), cut(first));
      ctx.beginPath();
      if (shaft.length > 1) hand ? sketchLine(ctx, shaft, hand) : trace(ctx, shaft, false);
      ctx.stroke();
      drawEnd(ctx, last, p, lw, u, hand && { ...hand, seed: hand.seed + 77 });
      drawEnd(ctx, first, [...p].reverse(), lw, u, hand && { ...hand, seed: hand.seed + 177 });
      break;
    }
    case 'rect':
      ctx.beginPath();
      if (hand) sketchRect(ctx, x, y, w, h, hand);
      else {
        ctx.lineJoin = 'miter';
        roundRect(ctx, x, y, w, h, 3 * u);
      }
      ctx.stroke();
      break;
    case 'ellipse':
      ctx.beginPath();
      if (hand) sketchEllipse(ctx, x, y, w, h, hand);
      else ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'pen': {
      const p = s.pts ?? [];
      ctx.beginPath();
      if (p.length) ctx.moveTo(p[0][0], p[0][1]);
      for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
      if (p.length) ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      ctx.stroke();
      break;
    }
    case 'hi':
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.45;
      ctx.fillRect(x, y, w, h);
      break;
    case 'text': {
      const line = lineOf(s);
      ctx.translate(x, y);
      if (s.rot) ctx.rotate((s.rot * Math.PI) / 180);
      drawLetters(ctx, s, c, line.on ? { c: line.c || (isLight(c) ? 'rgba(20,20,20,.55)' : 'rgba(255,255,255,.85)'), w: (size * line.w) / 100 } : null);
      break;
    }
    case 'bubble': {
      const r = size * 0.6, line = lineOf(s), body = new Path2D();
      roundRect(body, x, y, w, h, r);
      if (s.tail) {
        const [tx, ty] = s.tail, cx = x + w / 2, cy = y + h / 2;
        if (tx < x || tx > x + w || ty < y || ty > y + h) {
          const a = Math.atan2(ty - cy, tx - cx), b = Math.min(size * 0.55, Math.min(w, h) * 0.45);
          // From the nearest point of the bubble's inside, so that a wide bubble's tail does not start far away.
          const ox = Math.max(x + r + b, Math.min(x + w - r - b, tx)), oy = Math.max(y + h * 0.35, Math.min(y + h * 0.65, ty));
          const sx = w > 2 * (r + b) ? ox : cx, g = Math.atan2(ty - oy, tx - sx) || a, tail = new Path2D();
          // The same way round as the bubble, otherwise there would be a hole where they meet.
          tail.moveTo(sx + b * Math.sin(g), oy - b * Math.cos(g));
          tail.lineTo(tx, ty);
          tail.lineTo(sx - b * Math.sin(g), oy + b * Math.cos(g));
          tail.closePath();
          body.addPath(tail);
        }
      }
      if (line.on) {
        // Under the whole: where the tail joins it, it is not seen.
        ctx.strokeStyle = line.c || inkOn(c);
        ctx.lineWidth = (size * line.w) / 50;
        ctx.stroke(body);
      }
      ctx.fill(body);
      ctx.translate(x, y);
      drawLetters(ctx, s, inkOn(c), null);
      break;
    }
    case 'step': {
      ctx.beginPath();
      ctx.arc(s.x1, s.y1, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isLight(c, 230) ? '#141414' : '#ffffff';
      ctx.lineWidth = size * 0.13;
      ctx.stroke();
      const t = s.t ?? '';
      ctx.font = `700 ${size * (t.length > 2 ? 0.75 : 1)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = inkOn(c);
      ctx.fillText(t, s.x1, s.y1 + size * 0.05);
      break;
    }
    case 'stamp':
      drawStamp(ctx, s.t ?? 'check', x, y, Math.min(w, h));
      break;
  }
  ctx.restore();
}

function drawSpots(ctx: Ctx, spots: Shape[], doc: Doc) {
  if (!spots.length) return;
  // It darkens what is there: an empty part stays empty.
  const [x, y, w, h] = doc.rect;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(12,16,14,.58)';
  ctx.beginPath();
  ctx.rect(x - 1, y - 1, w + 2, h + 2);
  // The clips are cut one after the other: outside of every spot.
  ctx.clip();
  for (const s of spots) {
    const [a, b, c, d] = boxOf(s);
    ctx.beginPath();
    ctx.rect(x - 1, y - 1, w + 2, h + 2);
    if (s.oval) ctx.ellipse(a + c / 2, b + d / 2, c / 2, d / 2, 0, 0, Math.PI * 2);
    else roundRect(ctx, a, b, c, d, 10 * doc.unit);
    ctx.clip('evenodd');
  }
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.restore();
}

// ---- Pictures with edges, corners, outline and shadow

interface Piece {
  w: number;
  h: number;
  edges: Edges;
  radius: number[];
}

/**
 * `rim`: the white of a torn edge is all along it, or (`seen`) only where there is something of the picture, or it is not drawn.
 */
function drawPiece(ctx: Ctx, p: Piece, unit: number, paper: string, line: { c: string; w: number } | null, content: (ctx: Ctx) => void, rim: 'all' | 'seen' | 'none' = 'all') {
  const outer = outline(p.w, p.h, p.edges, p.radius, unit), torn = SIDES.some((s) => p.edges[s]?.st === 'torn');
  if (line) {
    ctx.save();
    ctx.lineJoin = p.radius.some(Boolean) || SIDES.some((s) => p.edges[s] && p.edges[s]!.st !== 'straight') ? 'round' : 'miter';
    ctx.lineWidth = line.w * 2;
    ctx.strokeStyle = ctx.fillStyle = line.c;
    ctx.beginPath();
    trace(ctx, outer);
    ctx.stroke();
    if (paper) ctx.fill();
    else {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fill();
    }
    ctx.restore();
  }
  const fades = SIDES.filter((s) => p.edges[s]?.st === 'fade');
  const body = (c: Ctx) => {
    c.save();
    if (p.radius.some(Boolean) || SIDES.some((s) => p.edges[s])) {
      c.beginPath();
      trace(c, outer);
      if (torn) {
        if (rim === 'seen') {
          c.save();
          c.clip();
          content(c);
          c.globalCompositeOperation = 'source-atop';
        }
        c.fillStyle = '#ffffff';
        if (rim !== 'none') c.fill();
        if (rim === 'seen') c.restore();
        c.beginPath();
        trace(c, outline(p.w, p.h, p.edges, p.radius, unit, true));
        if (rim === 'seen') {
          // Inside it the picture comes again, in its own colours.
          c.globalCompositeOperation = 'destination-out';
          c.fill();
          c.globalCompositeOperation = 'source-over';
        }
      }
    } else {
      c.beginPath();
      c.rect(0, 0, p.w, p.h);
    }
    c.clip();
    if (paper) {
      c.fillStyle = paper;
      c.fillRect(0, 0, p.w, p.h);
    }
    content(c);
    c.restore();
  };
  if (!fades.length) return body(ctx);
  const m = ctx.getTransform(), [sheet, s] = canvas(ctx.canvas.width, ctx.canvas.height);
  s.setTransform(m);
  body(s);
  s.globalCompositeOperation = 'destination-out';
  for (const side of fades) {
    const z = p.edges[side]!.z * 4;
    const g = side === 't' ? s.createLinearGradient(0, 0, 0, z) : side === 'b' ? s.createLinearGradient(0, p.h, 0, p.h - z)
      : side === 'l' ? s.createLinearGradient(0, 0, z, 0) : s.createLinearGradient(p.w, 0, p.w - z, 0);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    s.fillStyle = g;
    if (side === 't') s.fillRect(-1, -1, p.w + 2, z + 1);
    if (side === 'b') s.fillRect(-1, p.h - z, p.w + 2, z + 1);
    if (side === 'l') s.fillRect(-1, -1, z + 1, p.h + 2);
    if (side === 'r') s.fillRect(p.w - z, -1, z + 1, p.h + 2);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sheet, 0, 0);
  ctx.restore();
}

function setShadow(ctx: Ctx, s: Shadow, unit: number, scale: number) {
  ctx.shadowColor = s.c + Math.round(s.op * 2.55).toString(16).padStart(2, '0');
  ctx.shadowBlur = s.blur * 2 * unit * scale;
  ctx.shadowOffsetX = (s.dir[0] - 1) * s.dist * unit * scale;
  ctx.shadowOffsetY = (s.dir[1] - 1) * s.dist * unit * scale;
}

function edgesOf(fx: Fx, unit: number, seed: number): Edges {
  const e = fx.edge;
  if (e.st === 'straight') return {};
  return Object.fromEntries(SIDES.map((s, i) => [s, e.sides[s] ? { st: e.st, z: e.z * unit, seed: seed + i * 2, at: 0 } : null]));
}

function drawPicture(ctx: Ctx, s: Shape, assets: Assets, unit: number, scale: number) {
  const a = assets.get(s.pic ?? ''), fx = s.fx, [x, y, w, h] = corners(s);
  if (!a || w < 1 || h < 1) return;
  const piece: Piece = { w, h, edges: fx ? edgesOf(fx, unit, 3) : {}, radius: Array(4).fill(fx?.round.on ? fx.round.r * unit : 0) };
  const line = fx?.line.on && fx.edge.st !== 'fade' ? { c: fx.line.c, w: fx.line.w * unit } : null;
  const put = (c: Ctx) => drawPiece(c, piece, unit, '', line, (q) => a.draw(q, [0, 0, w, h], scale));
  ctx.save();
  if (fx?.shadow.on) {
    const reach = (fx.shadow.blur * 2 + fx.shadow.dist + (line?.w ?? 0)) * unit + 4;
    const [sheet, c] = canvas(Math.min(16000, (w + 2 * reach) * scale), Math.min(16000, (h + 2 * reach) * scale));
    c.scale(scale, scale);
    c.translate(reach, reach);
    put(c);
    setShadow(ctx, fx.shadow, unit, scale);
    ctx.drawImage(sheet, x - reach, y - reach, sheet.width / scale, sheet.height / scale);
  } else {
    ctx.translate(x, y);
    put(ctx);
  }
  ctx.restore();
}

/** Blur and mosaic: this many pixels become one. */
export const blockOf = (s: Shape, unit: number) => (s.mode === 'mosaic' ? 12 : 9) * unit;

/**
 * Blur and mosaic: the covered part is first reduced to a few pixels, and only those are drawn back, so the original is
 * not in the saved picture.
 */
function drawVeil(ctx: Ctx, s: Shape, doc: Doc, assets: Assets) {
  const r = intersect(boxOf(s), doc.rect);
  if (!r) return;
  const [x, y, w, h] = r, block = blockOf(s, doc.unit);
  const nw = Math.max(1, Math.ceil(w / block)), nh = Math.max(1, Math.ceil(h / block));
  // Not smaller than a pixel of this sheet: the average of a block is taken in two steps.
  const k = 4, [mid, m] = canvas(nw * k, nh * k), [few, f] = canvas(nw, nh);
  m.scale((nw * k) / w, (nh * k) / h);
  m.translate(-x, -y);
  if (doc.paper) {
    m.fillStyle = doc.paper;
    m.fillRect(x, y, w, h);
  }
  drawGround(m, doc, assets, k / block);
  f.drawImage(mid, 0, 0, nw, nh);
  // On whole pixels of this sheet: half covered ones at its edge would let through what is under it.
  const { a, d, e, f: g } = ctx.getTransform(), left = (Math.floor(a * x + e) - e) / a, top = (Math.floor(d * y + g) - g) / d;
  const all: Rect = [left, top, (Math.ceil(a * (x + w) + e) - e) / a - left, (Math.ceil(d * (y + h) + g) - g) / d - top];
  ctx.save();
  // Where it is transparent, what is under it must not be seen (such a picture has a sheet of its own).
  ctx.clearRect(...all);
  if (doc.paper) {
    ctx.fillStyle = doc.paper;
    ctx.fillRect(...all);
  }
  ctx.imageSmoothingEnabled = s.mode !== 'mosaic';
  ctx.drawImage(few, ...all);
  ctx.restore();
}

function clipped(ctx: Ctx, clip: Rect | null | undefined, draw: () => void) {
  if (!clip) return draw();
  ctx.save();
  ctx.beginPath();
  ctx.rect(...clip);
  ctx.clip();
  draw();
  ctx.restore();
}

/** What the drawings are on: the original and the pictures put on it. */
function drawGround(ctx: Ctx, doc: Doc, assets: Assets, scale: number) {
  clipped(ctx, doc.keep, () => assets.get(doc.base.asset)?.draw(ctx, [0, 0, doc.base.w, doc.base.h], scale));
  for (const s of doc.shapes) {
    if (s.k === 'img') clipped(ctx, s.clip, () => drawPicture(ctx, s, assets, doc.unit, scale));
    if (s.k !== 'hole') continue;
    ctx.clearRect(...corners(s));
    if (doc.paper) {
      ctx.fillStyle = doc.paper;
      ctx.fillRect(...corners(s));
    }
  }
}

/** The drawings and pictures that are wholly in a part. */
export const drawnIn = (doc: Doc, area: Rect) => doc.shapes.filter((s) => s.k !== 'spot' && s.k !== 'hole' && inside(isText(s.k) ? boundsOf(s) : boxOf(s), area));

/**
 * A part of the picture as it is seen: with its coverings, and with the drawings that are wholly in it. Those are listed too,
 * because from then on they belong to the part.
 */
export function cutPart(doc: Doc, assets: Assets, area: Rect): { part: HTMLCanvasElement; taken: Shape[] } {
  const [part, ctx] = canvas(area[2], area[3]), ground = (s: Shape) => s.k === 'img' || s.k === 'hole' || s.k === 'cover';
  const taken = drawnIn(doc, area);
  ctx.translate(-area[0], -area[1]);
  if (doc.paper) {
    ctx.fillStyle = doc.paper;
    ctx.fillRect(...area);
  }
  // What was taken out of the middle is not seen, so it does not come along.
  const shown = doc.cuts.map((c): Rect => (c.dir === 'h' ? [area[0], c.a, area[2], c.b - c.a] : [c.a, area[1], c.b - c.a, area[3]]));
  drawContent(ctx, { ...doc, shapes: doc.shapes.filter((s) => ground(s) || taken.includes(s)) }, assets, 1);
  for (const r of shown) ctx.clearRect(...r);
  return { part, taken };
}

/**
 * Coverings are above every picture but under the drawings, whatever the order they were made in. The full ones are above the
 * others: a blur shows something of what is under it.
 */
export function drawOrder(doc: Doc): Shape[] {
  const rank = (s: Shape) => (s.k === 'img' ? 0 : s.k === 'cover' ? (s.mode === 'blur' || s.mode === 'mosaic' ? 1 : 1.5) : s.k === 'hi' ? 2 : s.k === 'spot' ? 3 : 4);
  return doc.shapes.filter((s) => s.k !== 'hole').sort((a, b) => rank(a) - rank(b));
}

/** Something is seen only `show` much: what was there before it is laid over it again. */
function faintly(ctx: Ctx, show: number | undefined, draw: () => void) {
  if (show === undefined || show >= 1) return draw();
  const [was, c] = canvas(ctx.canvas.width, ctx.canvas.height);
  c.drawImage(ctx.canvas, 0, 0);
  draw();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1 - show;
  ctx.drawImage(was, 0, 0);
  ctx.restore();
}

/** Those that are just appearing darken it more and more; what the others keep light is lit until then. */
function drawAllSpots(ctx: Ctx, spots: Shape[], doc: Doc) {
  const full = spots.filter((s) => s.show === undefined), some = spots.filter((s) => s.show !== undefined);
  if (!some.length) return drawSpots(ctx, spots, doc);
  const [was, c] = canvas(ctx.canvas.width, ctx.canvas.height);
  c.setTransform(ctx.getTransform());
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(ctx.canvas, 0, 0);
  c.restore();
  drawSpots(c, full, doc);
  drawSpots(ctx, spots, doc);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1 - Math.max(...some.map((s) => s.show!));
  ctx.drawImage(was, 0, 0);
  ctx.restore();
}

/** `part`: only the picture itself with what hides or darkens it, or only what is drawn on it. */
function drawContent(ctx: Ctx, doc: Doc, assets: Assets, scale: number, part: 'all' | 'picture' | 'drawings' = 'all') {
  if (part !== 'drawings') drawGround(ctx, doc, assets, scale);
  const order = drawOrder(doc).filter((s) => s.k !== 'img' && (part === 'all' || (part === 'picture') === (s.k === 'spot' || s.k === 'cover'))), spots = order.filter((s) => s.k === 'spot');
  for (const s of order) {
    if (s.k === 'spot') {
      if (s === spots[0]) drawAllSpots(ctx, spots, doc);
    } else if (s.k === 'cover') {
      // A covering is not cut by an earlier crop: it must never uncover anything.
      if (s.mode === 'blur' || s.mode === 'mosaic') drawVeil(ctx, s, doc, assets);
      else {
        ctx.fillStyle = '#141414';
        ctx.fillRect(...corners(s));
      }
    } else clipped(ctx, s.clip, () => faintly(ctx, s.show, () => (isText(s.k) ? drawText : drawShape)(ctx, s, doc)));
  }
}

/** Only what is drawn, on whatever the canvas has. */
export const drawOnly = (ctx: Ctx, doc: Doc) => drawContent(ctx, doc, new Map(), 1);

// ---- The whole

const SCREENS = { phone: '#0b0c0d', laptop: '#17191c' };

function drawDevice(ctx: Ctx, doc: Doc, l: Layout) {
  const d = l.device!, x = l.x, y = l.y, w = l.w, h = l.h;
  if (doc.fx.device.kind === 'phone') {
    const f = d.l, r = d.radius + f;
    ctx.fillStyle = '#8b9096';
    ctx.beginPath();
    for (const [a, b] of [[0.2, 0.08], [0.33, 0.08]]) roundRect(ctx, x - f * 1.12, y + h * a, f * 0.3, h * b, f * 0.1);
    roundRect(ctx, x + w + f * 0.82, y + h * 0.27, f * 0.3, h * 0.12, f * 0.1);
    ctx.fill();
    ctx.fillStyle = '#3a3e43';
    ctx.beginPath();
    roundRect(ctx, x - f, y - f, w + 2 * f, h + 2 * f, r);
    ctx.fill();
    ctx.fillStyle = SCREENS.phone;
    ctx.beginPath();
    roundRect(ctx, x - f * 0.82, y - f * 0.82, w + f * 1.64, h + f * 1.64, r * 0.97);
    ctx.fill();
    return;
  }
  const f = d.t, wide = w * 0.09, foot = d.b - f;
  ctx.fillStyle = SCREENS.laptop;
  ctx.beginPath();
  roundRect(ctx, x - f, y - f, w + 2 * f, h + 2 * f, d.radius + f);
  ctx.fill();
  ctx.fillStyle = '#4a4f55';
  ctx.beginPath();
  ctx.arc(x + w / 2, y - f / 2, f * 0.14, 0, Math.PI * 2);
  ctx.fill();
  const top = y + h + f, g = ctx.createLinearGradient(0, top, 0, top + foot);
  g.addColorStop(0, '#d9dce0');
  g.addColorStop(0.55, '#b9bec4');
  g.addColorStop(1, '#8d9399');
  ctx.fillStyle = g;
  ctx.beginPath();
  const a = x - f - wide, b = x + w + f + wide, q = foot * 0.75;
  ctx.moveTo(a, top - f * 0.2);
  ctx.lineTo(b, top - f * 0.2);
  ctx.lineTo(b, top + foot - q);
  ctx.quadraticCurveTo(b, top + foot, b - q * 2.4, top + foot);
  ctx.lineTo(a + q * 2.4, top + foot);
  ctx.quadraticCurveTo(a, top + foot, a, top + foot - q);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#9aa0a6';
  ctx.beginPath();
  roundRect(ctx, x + w / 2 - w * 0.075, top - f * 0.2, w * 0.15, foot * 0.36, foot * 0.18);
  ctx.fill();
}

export interface View {
  /** Pixels of the canvas for one pixel of the original. */
  scale: number;
  /** Which point of the whole (in its own pixels, see `layout`) is at the canvas's top left corner. */
  x: number;
  y: number;
}

/** Draws the part of the picture that the canvas sees. */
export function render(ctx: Ctx, doc: Doc, assets: Assets, view: View, l = layout(doc)) {
  // The screen of a device is not see-through: what is empty is dark there.
  if (l.device && !doc.paper) doc = { ...doc, paper: SCREENS[doc.fx.device.kind] };
  const { scale: z } = view, fx = doc.fx, u = doc.unit, W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  if (fx.back.on) {
    const stops = BACKS[fx.back.bg]?.[1] ?? ['#ffffff'], x = -view.x * z, y = -view.y * z, w = l.outW * z, h = l.outH * z;
    if (stops.length === 1) ctx.fillStyle = stops[0];
    else {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
      ctx.fillStyle = g;
    }
    ctx.fillRect(x, y, w, h);
  }

  // The picture with its edges and frame goes on a sheet of its own if it has a shadow, because the shadow is of the whole,
  // and if it can be seen through: its empty parts must not wipe out the background.
  const reach = fx.shadow.on ? Math.min(400, Math.ceil((fx.shadow.blur * 2 + fx.shadow.dist) * u * z)) : 0;
  let c = ctx, sheet: HTMLCanvasElement | null = null;
  if (fx.shadow.on || !doc.paper) {
    [sheet, c] = canvas(W + 2 * reach, H + 2 * reach);
    c.translate(reach, reach);
  }
  c.save();
  c.scale(z, z);
  c.translate(-view.x, -view.y);
  if (l.device) drawDevice(c, doc, l);
  const seen: Rect = [view.x - reach / z, view.y - reach / z, (W + 2 * reach) / z, (H + 2 * reach) / z];
  const lw = outlineWidth(doc), R = l.device ? l.device.radius : fx.round.on ? fx.round.r * u : 0;
  const lastRow = l.rows.length - 1, lastCol = l.cols.length - 1, E = l.device ? {} : edgesOf(fx, u, 1), C = doc.cut;
  const pieces = l.rows.flatMap((r, i) => l.cols.map((q, j) => ({ r, q, i, j })));
  const draw = (c: Ctx, only: 'line' | 'all' | 'picture' | 'drawings') => {
    for (const { r, q, i, j } of pieces) {
      const w = q.b - q.a, h = r.b - r.a, x = l.x + q.p, y = l.y + r.p;
      if (!intersect(seen, [x - lw - 1, y - lw - 1, w + 2 * lw + 2, h + 2 * lw + 2])) continue;
      const own = (s: 't' | 'r' | 'b' | 'l', at: number): Edge | null => (E[s] ? { ...E[s]!, at } : null);
      const cut = (n: number, at: number, flip = false): Edge | null => (C.st === 'straight' ? null : { st: C.st, z: C.z * u, seed: 20 + n, at, flip });
      const edges: Edges = {
        t: i ? cut(i, q.a, true) : own('t', q.a),
        b: i < lastRow ? cut(i + 1, q.a) : own('b', q.a),
        l: j ? cut(30 + j, r.a, true) : own('l', r.a),
        r: j < lastCol ? cut(31 + j, r.a) : own('r', r.a),
      };
      const radius = [!i && !j, !i && j === lastCol, i === lastRow && j === lastCol, i === lastRow && !j].map((on) => (on ? R : 0));
      c.save();
      c.translate(x, y);
      if (only === 'line') {
        // Every outline comes before every piece: the outline of one must not lie on the other.
        drawPiece(c, { w, h, edges, radius }, u, doc.paper, { c: fx.line.c, w: lw }, () => {}, doc.paper ? 'all' : 'none');
      } else {
        drawPiece(c, { w, h, edges, radius }, u, doc.paper, null, (k) => {
          k.translate(-q.a, -r.a);
          drawContent(k, doc, assets, z, only);
        }, only === 'all' ? 'all' : only === 'picture' ? 'seen' : 'none');
      }
      c.restore();
    }
  };
  if (lw) draw(c, 'line');
  draw(c, doc.paper ? 'all' : 'picture');
  c.restore();
  if (sheet) {
    if (fx.shadow.on) setShadow(ctx, fx.shadow, u, z);
    ctx.drawImage(sheet, -reach, -reach);
  }
  if (!doc.paper) {
    // Only the picture has a shadow: what is drawn on an empty part must not cast one on the background.
    ctx.shadowColor = 'transparent';
    ctx.scale(z, z);
    ctx.translate(-view.x, -view.y);
    draw(ctx, 'drawings');
  }
  ctx.restore();
}

/** The whole picture as it is saved; `region` in the saved picture's pixels: only that part (the pages of a PDF). */
export function renderSaved(doc: Doc, assets: Assets, region?: Rect, most = Infinity): HTMLCanvasElement {
  const l = layout(doc), W = Math.max(1, Math.round(l.outW * doc.scale)), H = Math.max(1, Math.round(l.outH * doc.scale));
  const [x, y, w, h] = region ?? [0, 0, W, H], k = Math.min(1, most / Math.max(w, h)), [c, ctx] = canvas(w * k, h * k);
  render(ctx, doc, assets, { scale: (W / l.outW) * k, x: (x * l.outW) / W, y: (y * l.outH) / H }, l);
  return c;
}

/** Turns or mirrors a picture, without loss. */
export function turned(a: Asset, how: 'right' | 'left' | 'mirror'): Asset {
  const swap = how !== 'mirror', [c, ctx] = canvas(swap ? a.h : a.w, swap ? a.w : a.h);
  if (how === 'right') ctx.setTransform(0, 1, -1, 0, a.h, 0);
  else if (how === 'left') ctx.setTransform(0, -1, 1, 0, 0, a.w);
  else ctx.setTransform(-1, 0, 0, 1, a.w, 0);
  ctx.drawImage(a.image, 0, 0);
  return new Asset(c);
}
