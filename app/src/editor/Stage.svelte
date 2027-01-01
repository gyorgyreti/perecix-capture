<script lang="ts" module>
  import type { Point, Shape, Zone } from './doc';
  export interface Dragged {
    x: number;
    y: number;
    label: string;
    zone?: Zone | null;
    /** Its size, if it is known: then it is shown where it will land. */
    size?: { w: number; h: number };
  }
  /** The way of something that moves, on the picture: its lines, the places with a number, and what it is like there, seen faintly. */
  export interface Way {
    ghosts: Shape[];
    lines: Point[][];
    stops: { p: Point; name: string; on: boolean }[];
  }
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { t } from '../lib/ui.svelte';
  import Icon from '../lib/Icon.svelte';
  import { bendOf, contentToOut, corners, intersect, landing, layout, moveShape, outToContent, withShapes, type Doc, type Rect } from './doc';
  import { clickedAt, cursorOf, dragHandle, handles, hits, shapeAt, straightened, type Handle } from './hit';
  import { boxOf, render } from './render';
  import { DRAWING, type Drawing, type Editor } from './state.svelte';
  import { cornersOf, fontOf, fromBox, inkOn, isText, LINE_HEIGHT, textBox } from './text';

  /**
   * `film`: it lies over the player of a video, at the same place and size, and can't be zoomed. `playing`: only the picture is
   * seen, without the handles.
   */
  let { ed, dragged = null, panKey = false, film = false, playing = false, way = null }: { ed: Editor; dragged?: Dragged | null; panKey?: boolean; film?: boolean; playing?: boolean; way?: Way | null } = $props();

  let box = $state<HTMLDivElement>(), sheet = $state<HTMLCanvasElement>(), area = $state<HTMLTextAreaElement>();
  let W = $state(0), H = $state(0), dpr = $state(devicePixelRatio || 1);
  /** Magnification: null fits the picture into the window. */
  let zoom = $state<number | null>(null);
  let pan = $state<Point>([0, 0]);
  let band = $state<Rect | null>(null);
  let cursor = $state('default');

  const l = $derived(ed.doc ? layout(ed.doc) : null);
  const one = $derived(1 / (ed.doc?.unit ?? 1));
  /** The space around it, both sides together; around a video it is the padding of the cutter's `main`. */
  const away = $derived(film ? 36 : 48);
  const fit = $derived(l ? Math.max(0.01, Math.min((W - away) / l.outW, (H - away) / l.outH, film ? 1 : one)) : 1);
  /** While something is dragged the picture may grow: this point of it stays at this place of the screen, at the same size. */
  let held = $state.raw<{ z: number; p: Point; s: Point } | null>(null);
  const z = $derived(held?.z ?? zoom ?? fit);
  const at = $derived.by((): Point => {
    if (!l) return [0, 0];
    if (held) {
      const o = contentToOut(l, held.p);
      return [held.s[0] - o[0] * z, held.s[1] - o[1] * z];
    }
    const place = (size: number, room: number, p: number) => {
      const free = room - size;
      return free >= 48 || zoom === null ? free / 2 : Math.max(free - 24, Math.min(24, free / 2 + p));
    };
    return [place(l.outW * z, W, pan[0]), place(l.outH * z, H, pan[1])];
  });

  // A picture opened anew starts fitted; a long page starts at its top, readable.
  let shown = '';
  $effect(() => {
    const id = ed.item?.id ?? '';
    if (id === shown || !l || !W) return;
    shown = id;
    const long = l.outH > l.outW * 2.5 && fit < one * 0.5;
    zoom = long ? Math.min(one, (W - 48) / l.outW) : null;
    pan = [0, long ? l.outH : 0];
  });

  $effect(() => {
    if (!box) return;
    // Known at once: until then a place in the window can't be told from one on the picture.
    [W, H] = [box.clientWidth, box.clientHeight];
    const o = new ResizeObserver(([e]) => {
      W = e.contentRect.width;
      H = e.contentRect.height;
      dpr = devicePixelRatio || 1;
    });
    o.observe(box);
    return () => o.disconnect();
  });

  let frame = 0;
  $effect(() => {
    ed.beat;
    const ghosts = (!playing && way?.ghosts) || [], doc = ed.doc && ghosts.length ? { ...ed.doc, shapes: [...ghosts, ...ed.doc.shapes] } : ed.doc, look = { scale: z * dpr, x: -at[0] / z, y: -at[1] / z }, w = Math.round(W * dpr), h = Math.round(H * dpr), lay = l;
    cancelAnimationFrame(frame);
    if (!sheet || !doc || !lay || !w || !h) return;
    const c = sheet, assets = ed.assets;
    frame = requestAnimationFrame(() => {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const ctx = c.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!film) squares(ctx, [-look.x * look.scale, -look.y * look.scale, lay.outW * look.scale, lay.outH * look.scale]);
      render(ctx, doc, assets, look, lay);
    });
  });

  /** Under everything, so that what is transparent is seen to be. Only here, not in the saved picture. */
  function squares(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect) {
    const n = Math.round(8 * dpr), c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = c.height = 2 * n;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 2 * n, 2 * n);
    g.fillStyle = '#d4d6d8';
    g.fillRect(0, 0, n, n);
    g.fillRect(n, n, n, n);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.fillStyle = ctx.createPattern(c, 'repeat')!;
    // Not beyond the picture: half a pixel of it would be seen as an edge.
    ctx.fillRect(0.5, 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
    ctx.restore();
  }

  // ---- Where things are on the screen

  const toScreen = (p: Point): Point => {
    const o = contentToOut(l!, p);
    return [at[0] + o[0] * z, at[1] + o[1] * z];
  };
  const toPicture = (e: { clientX: number; clientY: number }): Point => {
    const r = box!.getBoundingClientRect();
    return outToContent(l!, [(e.clientX - r.left - at[0]) / z, (e.clientY - r.top - at[1]) / z]);
  };
  const screenBox = (r: Rect): Rect => {
    const a = toScreen([r[0], r[1]]), b = toScreen([r[0] + r[2], r[1] + r[3]]);
    return [a[0], a[1], b[0] - a[0], b[1] - a[1]];
  };
  const picture = $derived<Rect>(l ? [at[0] + l.x * z, at[1] + l.y * z, l.w * z, l.h * z] : [0, 0, 0, 0]);
  const slack = $derived(6 / z);

  export function zoneAt(clientX: number, clientY: number): Zone | null {
    if (!box || !ed.doc) return null;
    const r = box.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    if (x < 0 || y < 0 || x > W || y > H) return null;
    return zones.find((q) => Math.abs(x - q.x) < 75 && Math.abs(y - q.y) < 22)?.zone ?? 'on';
  }
  export const contentAt = (clientX: number, clientY: number): Point => toPicture({ clientX, clientY });

  export function setZoom(next: number | null, focus?: { clientX: number; clientY: number }) {
    if (next === null || !l) {
      zoom = null;
      pan = [0, 0];
      return;
    }
    const n = Math.max(Math.min(fit, 0.05), Math.min(16, next)), r = box!.getBoundingClientRect();
    const fx = focus ? focus.clientX - r.left : W / 2, fy = focus ? focus.clientY - r.top : H / 2;
    const px = (fx - at[0]) / z, py = (fy - at[1]) / z;
    zoom = n;
    pan = [fx - px * n - (W - l.outW * n) / 2, fy - py * n - (H - l.outH * n) / 2];
  }
  export const step = (dir: 1 | -1) => setZoom(z * (dir > 0 ? 1.25 : 0.8));
  export const actual = () => setZoom(one);
  export const percent = () => Math.round((z / one) * 100);

  function wheel(e: WheelEvent) {
    if (!l || film) return;
    e.preventDefault();
    const lines = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) return setZoom(z * Math.exp(-e.deltaY * lines * 0.004), e);
    if (zoom === null) return;
    move(-(e.shiftKey ? e.deltaY : e.deltaX) * lines, -(e.shiftKey ? 0 : e.deltaY) * lines);
  }
  function move(dx: number, dy: number) {
    // From where it really is, so that it does not wind up beyond the edge.
    pan = [at[0] - (W - l!.outW * z) / 2 + dx, at[1] - (H - l!.outH * z) / 2 + dy];
  }

  // ---- Pointer

  type Drag =
    | { kind: 'pan'; x: number; y: number }
    /** `base`: the document it is moved in, with the copy or the lifted part already in it. */
    | { kind: 'move'; from: Doc; base: Doc; id: string; p: Point; moved: boolean }
    | { kind: 'lift'; p: Point; leave: boolean }
    | { kind: 'select'; p: Point }
    /** `off`: how far from the edge itself it was grabbed. */
    | { kind: 'handle'; from: Doc; id: string; h: Handle; off: Point }
    /** `over`: what it was pressed on. A click selects that, and nothing is drawn until it is dragged. */
    | { kind: 'draw'; from: Doc; shape: Shape; p: Point; x: number; y: number; over: string | null }
    | { kind: 'band'; p: Point };
  let drag: Drag | null = null;

  const change = (doc: Doc, id: string, f: (s: Shape) => Shape) => withShapes(doc, (all) => all.map((s) => (s.id === id ? f(s) : s)));
  const hold = (p: Point) => (held = { z, p, s: toScreen(p) });
  function letGo() {
    if (!held || !l) return;
    const [x, y] = at;
    held = null;
    // Zoomed in it stays where it is; otherwise all of it is fitted into the window again.
    if (zoom !== null) pan = [x - (W - l.outW * z) / 2, y - (H - l.outH * z) / 2];
  }

  /** Moved less than this it was a click. */
  const CLICK = 5;
  /** The frame of a text keeps this far from the letters. */
  const AWAY = 7;
  /** The handles of the selected shape; the ones on the sides only where there is room for them. */
  const grips = $derived.by(() => {
    const s = ed.shape;
    if (!s || !l) return [];
    if (isText(s.k)) {
      const all = handles(s, AWAY / z).map(([h, p]) => ({ h, p: toScreen(p) })), high = all.find((q) => q.h === 'turn')?.p, wide = textBox(s).w * z;
      // Where the one that turns it would be out of sight, it is on the other side.
      const low = !!high && (high[0] < 8 || high[1] < 8 || high[0] > W - 8 || high[1] > H - 8);
      return all.filter(({ h }) => h !== (low ? 'turn' : 'turnLow') && !((h === 'n' || h === 's') && wide < 24));
    }
    const [, , w, h] = screenBox(boxOf(s));
    const long = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * z;
    return handles(s).filter(([k]) => !((k === 'c1' || k === 'c2') && !s.bend && long < 60) && !(((k === 'n' || k === 's') && w < 44) || ((k === 'e' || k === 'w') && h < 44))).map(([h, p]) => ({ h, p: toScreen(p) }));
  });

  function handleAt(e: PointerEvent): Handle | null {
    if (!box) return null;
    const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best: Handle | null = null, least = 10;
    for (const { h, p } of grips) {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d <= least) [best, least] = [h, d];
    }
    return best;
  }

  function down(e: PointerEvent) {
    if (!ed.doc || !l || !W || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    const wasWriting = ed.writing;
    if (wasWriting) ed.stopWriting();
    box!.setPointerCapture(e.pointerId);
    if (e.button === 1 || panKey) {
      if (!film) drag = { kind: 'pan', x: e.clientX, y: e.clientY };
      return;
    }
    const doc = ed.doc, tool = ed.tool, h = handleAt(e);
    let p = toPicture(e);
    if (h && ed.shape) {
      hold(p);
      const edge = /^[nesw]+$/.test(h) && handles(ed.shape).find(([k]) => k === h)?.[1];
      drag = { kind: 'handle', from: doc, id: ed.shape.id, h, off: edge ? [p[0] - edge[0], p[1] - edge[1]] : [0, 0] };
      return;
    }
    if (tool === 'crop' || tool === 'band') {
      drag = { kind: 'band', p };
      return;
    }
    if (tool === 'select' && !(ed.shape && hits(ed.shape, p, slack))) {
      ed.sel = null;
      const a = ed.area;
      if (a && p[0] >= a[0] && p[1] >= a[1] && p[0] <= a[0] + a[2] && p[1] <= a[1] + a[3]) drag = { kind: 'lift', p, leave: e.altKey };
      else {
        ed.area = null;
        drag = { kind: 'select', p };
      }
      return;
    }
    // The selected shape can be moved without changing to another tool.
    const free = tool === 'cursor' || tool === 'size' || tool === 'fx';
    const under = free ? shapeAt(doc, p, slack) : ed.shape && hits(ed.shape, p, slack) ? ed.shape : isText(tool) ? textAt(doc, p) : null;
    if (under) {
      let id = under.id, base = doc;
      if (e.altKey) {
        id = `${id}c${Date.now().toString(36)}`;
        base = { ...doc, shapes: [...doc.shapes, { ...under, id }] };
        ed.show(base);
      }
      ed.sel = id;
      hold(p);
      drag = { kind: 'move', from: doc, base, id, p, moved: e.altKey };
      return;
    }
    ed.sel = null;
    if (free) {
      if (!film) drag = { kind: 'pan', x: e.clientX, y: e.clientY };
      return;
    }
    const over = clickedAt(doc, p, slack, tool)?.id ?? null;
    // The click that ends a text does not begin a new one.
    if (wasWriting && isText(tool)) {
      ed.sel = over;
      return;
    }
    if (tool === 'text') {
      // Beside the picture what is written would not be seen.
      const o = contentToOut(l!, p);
      p = outToContent(l!, [Math.max(0, Math.min(l!.w, o[0])), Math.max(0, Math.min(l!.h, o[1]))]);
    }
    const s = ed.make(tool as Drawing, p);
    drag = { kind: 'draw', from: doc, shape: s, p, x: e.clientX, y: e.clientY, over };
    if (s.k === 'step' || s.k === 'text') draw(e);
  }

  const textAt = (doc: Doc, p: Point) => [...doc.shapes].reverse().find((s) => isText(s.k) && hits(s, p, slack)) ?? null;

  /** Does the pointer show that a click selects what is there? Not over what is large: there one aims to draw. */
  const clickable = (doc: Doc, p: Point) => {
    const s = (DRAWING as readonly string[]).includes(ed.tool) ? clickedAt(doc, p, slack, ed.tool) : null;
    return !!s && s.k !== 'img' && s.k !== 'spot';
  };

  function draw(e: PointerEvent) {
    if (drag?.kind !== 'draw') return;
    const { from, p } = drag;
    let s = drag.shape, q = toPicture(e);
    if (s.k === 'pen') s = { ...s, pts: [...s.pts!, q], x2: q[0], y2: q[1] };
    else if (s.k === 'step') s = { ...s, x1: q[0], y1: q[1], x2: q[0], y2: q[1] };
    else if (s.k === 'text') {
      const size = s.size!, [x, y, w, h] = corners({ x1: p[0], y1: p[1], x2: q[0], y2: q[1] }), { box: _, ...free } = s;
      // A click begins a text that is as wide as what is written; dragging gives it a box.
      s = w * z > 16 ? { ...s, x1: x, y1: y, x2: x, y2: y, box: [Math.max(size, w), h > size * LINE_HEIGHT * 1.5 ? h : 0] }
        : { ...free, x1: p[0] - textBox(free).x, y1: p[1] - textBox(free).y - size * 0.62, x2: p[0], y2: p[1] };
    } else if (s.k === 'bubble') {
      const { x: px, y: py } = textBox(s), far = Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 24;
      // Pressed where it points to, released where the text goes.
      s = { ...s, x1: q[0] - px, y1: q[1] - py - s.size! * 0.62, x2: q[0], y2: q[1], tail: far ? p : [q[0], q[1] + s.size! * 3] };
    } else {
      if (e.shiftKey || s.k === 'stamp') q = straightened(s.k, p, q);
      s = { ...s, x2: q[0], y2: q[1] };
    }
    drag.shape = s;
    if (drag.over && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < CLICK) return;
    drag.over = null;
    ed.show({ ...from, shapes: [...from.shapes, s] });
    ed.sel = s.id;
  }

  function onmove(e: PointerEvent) {
    if (!ed.doc || !l) return;
    const g = drag;
    if (!g) {
      const h = handleAt(e), p = toPicture(e), free = ['cursor', 'size', 'fx'].includes(ed.tool);
      const a = ed.area, on = !!a && p[0] >= a[0] && p[1] >= a[1] && p[0] <= a[0] + a[2] && p[1] <= a[1] + a[3];
      cursor = panKey ? 'grab' : h ? cursorOf(h) : on ? 'move' : (free ? shapeAt(ed.doc, p, slack) : ed.shape && hits(ed.shape, p, slack)) ? 'move'
        : free ? (zoom === null ? 'default' : 'grab') : isText(ed.tool) && textAt(ed.doc, p) ? 'move' : clickable(ed.doc, p) ? 'pointer' : ed.tool === 'text' ? 'text' : 'crosshair';
      return;
    }
    if (g.kind === 'pan') {
      if (zoom !== null) move(e.clientX - g.x, e.clientY - g.y);
      g.x = e.clientX;
      g.y = e.clientY;
      return;
    }
    const p = toPicture(e);
    if (g.kind === 'lift') {
      if (Math.hypot(p[0] - g.p[0], p[1] - g.p[1]) * z < 3) return;
      const from = ed.doc, r = ed.lift(g.leave);
      if (!r) return;
      hold(g.p);
      ed.show(r.doc);
      ed.sel = r.id;
      drag = { kind: 'move', from, base: r.doc, id: r.id, p: g.p, moved: true };
      return onmove(e);
    }
    if (g.kind === 'move') {
      let dx = p[0] - g.p[0], dy = p[1] - g.p[1];
      if (!g.moved && Math.hypot(dx, dy) * z < 3) return;
      g.moved = true;
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      ed.show(change(g.base, g.id, (s) => moveShape(s, dx, dy)));
    } else if (g.kind === 'handle') ed.show(change(g.from, g.id, (s) => dragHandle(s, g.h, [p[0] - g.off[0], p[1] - g.off[1]], e.shiftKey)));
    else if (g.kind === 'draw') draw(e);
    else {
      const [x, y, w, h] = ed.doc.rect, q = g.kind === 'select' && e.shiftKey ? straightened('rect', g.p, p) : p, r = corners({ x1: g.p[0], y1: g.p[1], x2: q[0], y2: q[1] });
      if (g.kind === 'select') ed.area = whole(intersect(r, ed.doc.rect));
      else if (ed.tool === 'crop') band = r;
      else band = ed.bandDir === 'h' ? [x, r[1], w, r[3]] : [r[0], y, r[2], h];
    }
  }

  /** Whole pixels, so that a part cut out stays sharp. */
  function whole(r: Rect | null): Rect | null {
    if (!r) return null;
    const x = Math.round(r[0]), y = Math.round(r[1]), w = Math.round(r[0] + r[2]) - x, h = Math.round(r[1] + r[3]) - y;
    return w > 0 && h > 0 ? [x, y, w, h] : null;
  }

  function up(e: PointerEvent) {
    const g = drag;
    drag = null;
    if (g?.kind === 'move' || g?.kind === 'handle') letGo();
    if (!g || !ed.doc) return;
    // A click inside the selected part, or one that is hardly larger than a click, selects nothing.
    if (g.kind === 'lift' || (g.kind === 'select' && ed.area && Math.min(ed.area[2], ed.area[3]) * z < 4)) ed.area = null;
    if (g.kind === 'move' || g.kind === 'handle') ed.settle(g.from);
    if (g.kind === 'band' && band) {
      const b = band;
      if (b[2] * z > 4 && b[3] * z > 4) ed.tool === 'crop' ? ed.crop(b) : ed.bandDir === 'h' ? ed.takeOut(b[1], b[1] + b[3]) : ed.takeOut(b[0], b[0] + b[2]);
    }
    band = null;
    if (g.kind !== 'draw') return;
    if (g.over) {
      ed.sel = g.over;
      cursor = 'move';
      return;
    }
    let s = g.shape;
    const small = Math.hypot(e.clientX - g.x, e.clientY - g.y) < CLICK;
    if (small && s.k === 'stamp') {
      const d = 22 * ed.doc.unit;
      s = { ...s, x1: g.p[0] - d, y1: g.p[1] - d, x2: g.p[0] + d, y2: g.p[1] + d };
    } else if (small && !['step', 'text', 'bubble', 'pen'].includes(s.k)) {
      // Only a click: nothing was drawn.
      ed.show(g.from);
      ed.sel = null;
      return;
    }
    if (s.k === 'bubble' && small) g.shape = s;
    ed.show({ ...g.from, shapes: [...g.from.shapes.filter((q) => q.id !== s.id), s] });
    ed.settle(g.from);
    ed.sel = s.id;
    if (isText(s.k)) write(s.id);
  }

  function cancel() {
    if (drag && 'from' in drag) ed.show(drag.from);
    if (drag?.kind === 'select') ed.area = null;
    drag = held = null;
    band = null;
  }

  // ---- Writing on the picture

  export async function write(id: string) {
    ed.sel = id;
    ed.writing = id;
    await tick();
    area?.focus();
    area?.select();
  }
  function twice(e: MouseEvent) {
    if (!ed.doc) return;
    const s = shapeAt(ed.doc, toPicture(e), slack);
    if (s && isText(s.k)) void write(s.id);
  }
  /** Back to the writing, after something was set in the panel. */
  export const goOn = () => area?.focus();
  const written = $derived.by(() => {
    const s = ed.writing ? ed.shape : null;
    if (!s || !l) return null;
    const b = textBox(s), size = s.size ?? 16, boxed = !!s.box?.[0], align = s.align ?? 'left';
    // Without a width of its own the field is wider than the text, so that it does not begin to scroll before that grows.
    const more = boxed ? 0 : size, [x, y] = toScreen(fromBox(s, [b.x - more * { left: 0, center: 0.5, right: 1 }[align], b.y]));
    // It has the size of the picture and is magnified: the rows break at the same letters as those that are drawn.
    return {
      t: s.t ?? '', w: b.width + more, h: b.rows.length * size * LINE_HEIGHT, caret: s.k === 'bubble' ? inkOn(s.c) : s.c,
      css: `transform: translate(${x}px, ${y}px) rotate(${s.rot ?? 0}deg) scale(${z}); font: ${fontOf(s, `/${LINE_HEIGHT}`)}; text-align: ${align}; white-space: ${boxed ? 'pre-wrap' : 'pre'}`,
    };
  });

  const marks = $derived.by(() => {
    const s = ed.shape;
    if (!s || !l) return null;
    const join = (p: Point[]) => p.map((q) => toScreen(q).join(' ')).join('L');
    const turn = grips.find((q) => q.h === 'turn' || q.h === 'turnLow'), side = turn && grips.find((q) => q.h === (turn.h === 'turn' ? 'n' : 's'))?.p;
    return { box: screenBox(boxOf(s)), frame: s.k !== 'arrow' && !isText(s.k), text: isText(s.k) && join(cornersOf(s, AWAY / z)), stem: turn && side && `${side.join(' ')}L${turn.p.join(' ')}`, bend: s.bend && [[s.x1, s.y1], ...bendOf(s), [s.x2, s.y2]].map((p) => toScreen(p as Point).join(' ')).join('L') };
  });
  const trail = $derived(way && l && {
    d: way.lines.map((p) => `M${p.map((q) => toScreen(q).join(' ')).join('L')}`).join(''),
    // The number is above its place, or under it at the top.
    stops: way.stops.map((s) => {
      const [x, y] = toScreen(s.p), wide = Math.max(20, 12 + s.name.length * 7);
      return { ...s, x, y, wide, top: y > 44 ? y - 38 : y + 18 };
    }),
  });
  const b = $derived(band && screenBox(band));
  const chosen = $derived(ed.area && screenBox(ed.area));
  /** The places to drop a picture beside this one; anywhere else it stays where it is dropped. */
  const zones = $derived.by(() => {
    const [x, y, w, h] = picture, near = (v: number, room: number, edge: number) => Math.max(edge, Math.min(room - edge, v)), mx = near(x + w / 2, W, 80), my = near(y + h / 2, H, 60);
    return ([['l', x, my], ['r', x + w, my], ['t', mx, y], ['b', mx, y + h]] as [Zone, number, number][]).map(([zone, a, c]) => ({ zone, x: near(a, W, 80), y: near(c, H, 24) }));
  });
  const landed = $derived(dragged?.size && dragged.zone && ed.doc && box ? screenBox(landing(ed.doc, dragged.size, dragged.zone, toPicture({ clientX: dragged.x, clientY: dragged.y }))) : null);
  const zoneNames = { l: 'zoneL', r: 'zoneR', t: 'zoneT', b: 'zoneB' } as const;

  $effect(() => {
    ed.tool;
    untrack(() => (cursor = 'default'));
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={["stage", film && "film"]} bind:this={box} style="cursor: {cursor}" role="application" aria-label={t('editedPicture')}
  onpointerdown={down} onpointermove={onmove} onpointerup={up} onpointercancel={cancel} ondblclick={twice} onwheel={wheel}
>
  <canvas bind:this={sheet} style="width: {W}px; height: {H}px"></canvas>
  {#if ed.doc && l}
    <svg width={W} height={H} aria-hidden="true">
      {#if b}
        {#if ed.tool === 'crop'}
          <path fill="rgba(20,20,20,.45)" fill-rule="evenodd" d="M{picture[0]} {picture[1]}h{picture[2]}v{picture[3]}h{-picture[2]}zM{b[0]} {b[1]}h{b[2]}v{b[3]}h{-b[2]}z" />
          <rect class="edge" x={b[0]} y={b[1]} width={b[2]} height={b[3]} />
        {:else}
          <rect class="out" x={b[0]} y={b[1]} width={b[2]} height={b[3]} />
        {/if}
      {/if}
      {#if chosen && !dragged}
        <rect class="under" x={chosen[0]} y={chosen[1]} width={chosen[2]} height={chosen[3]} />
        <rect class="part" x={chosen[0]} y={chosen[1]} width={chosen[2]} height={chosen[3]} />
      {/if}
      {#if landed}<rect class="land" x={landed[0]} y={landed[1]} width={landed[2]} height={landed[3]} rx="2" />{/if}
      {#if trail && !playing}
        <path class="under" d={trail.d} /><path class="bend" d={trail.d} />
        {#each trail.stops as s (s.name)}
          <circle class="stop" cx={s.x} cy={s.y} r="4" />
          <rect class={['name', s.on && 'on']} x={s.x - s.wide / 2} y={s.top} width={s.wide} height="20" rx="10" />
          <text class={{ on: s.on }} x={s.x} y={s.top + 14.5}>{s.name}</text>
        {/each}
      {/if}
      {#if marks && !dragged && !playing}
        {#if marks.bend}<path class="under" d="M{marks.bend}" /><path class="bend" d="M{marks.bend}" />{/if}
        {#if marks.frame}<rect class="sel" x={marks.box[0] - 3} y={marks.box[1] - 3} width={marks.box[2] + 6} height={marks.box[3] + 6} rx="2" />{/if}
        {#if marks.text}<path class="sel" d="M{marks.text}z" />{/if}
        {#if !ed.writing}
          {#if marks.stem}<path class="stem" d="M{marks.stem}" />{/if}
          {#each grips as h (h.h)}<circle class={{ soft: h.h === 'c1' || h.h === 'c2', turn: h.h.startsWith('turn') }} cx={h.p[0]} cy={h.p[1]} r="5.5" />{/each}
        {/if}
      {/if}
    </svg>
    {#if written}
      <textarea
        bind:this={area} value={written.t} spellcheck="false" aria-label={t('words')}
        style="width: {written.w}px; height: {written.h}px; caret-color: {written.caret}; {written.css}"
        oninput={(e) => ed.update(ed.writing!, { t: e.currentTarget.value }, 'text')}
        onpointerdown={(e) => e.stopPropagation()}
        onkeydown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) ed.stopWriting();
        }}
        onblur={(e) => ed.setting || (e.relatedTarget as Element | null)?.closest('aside') || ed.stopWriting()}
      ></textarea>
    {/if}
    {#if dragged}
      <div class="zones" aria-hidden="true">
        {#each zones as { zone, x, y } (zone)}
          <div class={["zone", dragged.zone === zone && "on"]} style="left: {x}px; top: {y}px">{t(zoneNames[zone as keyof typeof zoneNames])}</div>
        {/each}
      </div>
    {/if}
  {:else}
    <div class="empty">
      <Icon name="img" size={28} />
      <b>{t('nothingOpen')}</b>
      <span class="muted">{t('nothingOpenHint')}</span>
    </div>
  {/if}
</div>

<style>
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: var(--stage);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  canvas,
  svg {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
  }
  canvas {
    /* So that a white picture's edge is seen on the light background. */
    filter: drop-shadow(0 0 1px rgba(20, 20, 20, 0.35));
  }
  .film {
    background: none;
  }
  .film canvas {
    filter: none;
  }
  svg {
    pointer-events: none;
  }
  .sel {
    fill: none;
    stroke: #2563eb;
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
  }
  .under {
    fill: none;
    stroke: #ffffff;
    stroke-width: 1.5;
  }
  .part {
    fill: rgba(37, 99, 235, 0.08);
    stroke: #26282b;
    stroke-width: 1.5;
    stroke-dasharray: 5 5;
    animation: march 0.6s linear infinite;
  }
  @keyframes march {
    to {
      stroke-dashoffset: -10;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .part {
      animation: none;
    }
  }
  .bend {
    fill: none;
    stroke: #2563eb;
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
  }
  .land {
    fill: rgba(37, 99, 235, 0.14);
    stroke: #2563eb;
    stroke-width: 2;
  }
  .edge {
    fill: none;
    stroke: #ffffff;
    stroke-width: 1.5;
  }
  .out {
    fill: rgba(212, 61, 42, 0.28);
    stroke: #d43d2a;
    stroke-width: 1.5;
  }
  circle {
    fill: #ffffff;
    stroke: #2563eb;
    stroke-width: 2;
  }
  circle.soft {
    fill: #2563eb;
    stroke: #ffffff;
  }
  circle.turn {
    fill: #1fa971;
    stroke: #ffffff;
  }
  circle.stop {
    fill: #2563eb;
    stroke: #ffffff;
    stroke-width: 1.5;
  }
  .name {
    fill: #ffffff;
    stroke: #2563eb;
    stroke-width: 1.5;
  }
  .name.on {
    fill: #2563eb;
    stroke: #ffffff;
  }
  text {
    fill: #1d4fd7;
    font-size: 12px;
    font-weight: 700;
    text-anchor: middle;
  }
  text.on {
    fill: #ffffff;
  }
  .stem {
    stroke: #2563eb;
    stroke-width: 1.5;
  }
  textarea {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    display: block;
    margin: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    /* The canvas draws the letters, this only gives the caret and the selection. */
    color: transparent;
    resize: none;
    overflow: hidden;
    text-rendering: geometricPrecision;
    word-break: keep-all;
    overflow-wrap: anywhere;
    user-select: text;
    -webkit-user-select: text;
  }
  .zone {
    position: absolute;
    padding: 6px 12px;
    border: 1.5px solid #2563eb;
    border-radius: 9px;
    transform: translate(-50%, -50%);
    background: #ffffff;
    color: #1d4fd7;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    pointer-events: none;
  }
  .zone.on {
    background: #2563eb;
    color: #ffffff;
  }
  .empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    color: var(--muted);
    text-align: center;
  }
  .empty b {
    margin-top: 6px;
    color: var(--text);
  }
</style>
