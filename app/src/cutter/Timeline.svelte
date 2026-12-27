<script lang="ts">
  // The time line: the frames of the video, its sound, what is taken out, and what is selected.
  import { onMount } from 'svelte';
  import { api, type Part } from '../lib/api';
  import { clock, FPS } from '../lib/time';
  import { t } from '../lib/ui.svelte';
  import { slid, type Cuts } from './cuts';
  import type { Film } from './state.svelte';

  let { f, seconds }: { f: Film; seconds: (pictures: number) => string } = $props();

  const RULER = 24, HEIGHT = 92, WAVE = 26, NEAR = 10, SNAP = 7;
  const sound = $derived(!!f.item.film!.sound), tall = $derived(sound ? HEIGHT - WAVE : HEIGHT);
  let box = $state<HTMLElement>(), width = $state(1000), canvas = $state<HTMLCanvasElement>();

  /** From pictures to points. */
  const px = (n: number) => ((n - f.view) / f.span) * width;
  const pc = (n: number) => ((n - f.view) / f.span) * 100;
  /** The seen part of a cut, so that its label is in the middle of what is seen; its ends stay just outside. */
  const seenPart = ([a, b]: Part): Part => [Math.max(-1, pc(a)), Math.min(101, pc(b))];

  // ---- Frames: new ones are only asked for when the view has settled

  interface Tile { from: number; to: number; src: string }
  let tiles = $state.raw<Tile[]>([]);
  let seen = $state(false), timer = 0;
  $effect(() => {
    const { view, span, all } = f, each = Math.max(1, (span * tall * (f.item.w / f.item.h)) / Math.max(200, width));
    clearTimeout(timer);
    const make = () => {
      const out: Tile[] = [];
      for (let i = Math.floor(view / each); i * each < Math.min(all, view + span); i++) {
        const n = Math.min(all - 1, Math.floor((i + 0.5) * each));
        out.push({ from: i * each, to: Math.min(all, (i + 1) * each), src: api.filmFrame(f.item.id, n, 140) });
      }
      tiles = out;
      seen = true;
    };
    if (seen) timer = window.setTimeout(make, 160);
    else make();
  });

  // ---- Sound: fifty heights in a second

  let peaks = $state.raw<Uint8Array | null>(null);
  onMount(() => {
    if (sound) void api.asset(f.item.id, 'wave').then((b) => (peaks = new Uint8Array(b))).catch(() => {});
    const o = new ResizeObserver(() => (width = box!.clientWidth || 1));
    o.observe(box!);
    return () => {
      o.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(panning);
    };
  });
  $effect(() => {
    if (!canvas || !peaks) return;
    const k = devicePixelRatio, w = (canvas.width = Math.round(width * k)), h = (canvas.height = WAVE * k), c = canvas.getContext('2d')!;
    c.fillStyle = getComputedStyle(canvas).color;
    const bar = 3 * k, gap = 2 * k, per = (f.span / FPS) * 50 / w;
    for (let x = 0; x < w; x += bar + gap) {
      const a = (f.view / FPS) * 50 + x * per, b = Math.max(a + 1, a + (bar + gap) * per);
      let top = 0;
      for (let i = Math.floor(a); i < b && i < peaks.length; i++) top = Math.max(top, peaks[i]);
      const tall = Math.max(k, Math.sqrt(top / 255) * (h - 4 * k));
      c.fillRect(x, (h - tall) / 2, bar, tall);
    }
  });

  const ticks = $derived.by(() => {
    const s = f.span / FPS, each = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((n) => s / n <= width / 90) ?? 1800, out: { at: number; text: string }[] = [];
    for (let i = Math.ceil(f.view / FPS / each); i * each * FPS < f.view + f.span * 0.985; i++) {
      const at = i * each;
      out.push({ at: at * FPS, text: each < 1 ? clock(at) + (at % 1 ? '½' : '') : clock(at) });
    }
    return out;
  });

  // ---- Pointer

  type Grab = 'seek' | 'range' | 'whole' | 'from' | 'to' | 'cut-from' | 'cut-to' | 'start' | 'end';
  let grab: { kind: Grab; x: number; at: number; base: Cuts; now: number; cut: Part | null; sel: Part | null; moved: boolean } | null = null, last: PointerEvent | null = null, panning = 0;
  /** What a press would take hold of here: the pointer's shape tells it. */
  let over = $state<Grab>('range');

  const where = (e: { clientX: number }) => e.clientX - box!.getBoundingClientRect().left;
  const timeAt = (x: number) => Math.max(0, Math.min(f.all, f.view + (x / width) * f.span));
  function snapped(n: number, to: number[]) {
    let best = n, d = (SNAP / width) * f.span;
    for (const s of to) if (Math.abs(s - n) < d) [best, d] = [s, Math.abs(s - n)];
    return Math.round(best);
  }

  function what(x: number, y: number): Grab {
    const near = (n: number) => Math.abs(px(n) - x) <= NEAR, [a, b] = f.ends;
    if (y < RULER) return 'seek';
    if (f.sel) {
      // Something always stays between the two ends of a narrow one, to move it by.
      const [from, to] = f.sel.map(px), inside = Math.min(NEAR, (to - from) / 3);
      if (x >= from - NEAR && x <= from + inside) return 'from';
      if (x <= to + NEAR && x >= to - inside) return 'to';
      if (x > from && x < to && f.sel[1] - f.sel[0] < f.all) return 'whole';
    }
    if (f.cut && f.cut[0] > 0 && near(f.cut[0])) return 'cut-from';
    if (f.cut && f.cut[1] < f.all && near(f.cut[1])) return 'cut-to';
    if (x >= px(a) - 16 && x <= px(a) + 6) return 'start';
    if (x <= px(b) + 16 && x >= px(b) - 6) return 'end';
    return 'range';
  }

  function down(e: PointerEvent) {
    if (e.button) return;
    const x = where(e), kind = (over = what(x, e.clientY - box!.getBoundingClientRect().top));
    box!.setPointerCapture(e.pointerId);
    grab = { kind, x, at: timeAt(x), base: f.c, now: f.t, cut: f.cut, sel: f.sel, moved: false };
    if (kind === 'seek') f.go(timeAt(x), true);
    // Only one thing is selected at a time.
    else f.pen.sel = null;
  }
  function move(e: PointerEvent) {
    if (!grab) {
      over = what(where(e), e.clientY - box!.getBoundingClientRect().top);
      return;
    }
    last = e;
    const g = grab, x = where(e);
    if (g.kind !== 'seek' && !g.moved && Math.abs(x - g.x) < 5) return;
    g.moved = true;
    const now = timeAt(x), own = [g.now, ...g.base.splits], all = [...own, ...g.base.cuts.flat()];
    if (g.kind === 'seek') f.go(now, true);
    else if (g.kind === 'range') {
      const a = snapped(g.at, all), b = snapped(now, all);
      f.picked = -1;
      f.sel = a === b ? null : [Math.min(a, b), Math.max(a, b)];
      f.go(b > a ? b - 1 : b, true);
    } else if (g.kind === 'whole') {
      f.sel = slid(g.sel!, now - g.at, f.all, all, (SNAP / width) * f.span);
      f.go(f.sel[0], true);
    } else if (g.kind === 'from') {
      const at = Math.min(snapped(now, all), f.sel![1] - 1);
      f.sel = [at, f.sel![1]];
      f.go(at, true);
    } else if (g.kind === 'to') {
      const at = Math.max(snapped(now, all), f.sel![0] + 1);
      f.sel = [f.sel![0], at];
      f.go(at - 1, true);
    } else if (g.kind === 'start' || g.kind === 'end') f.trim(g.base, g.kind, snapped(now, own));
    else f.shift(g.base, g.cut!, g.kind === 'cut-from' ? 0 : 1, snapped(now, own));
    // At the edge of a zoomed time line it goes on by itself.
    if (f.zoom > 1 && (x < 0 || x > width) && !panning) panning = requestAnimationFrame(pan);
  }
  function pan() {
    panning = 0;
    if (!grab || !last) return;
    const x = where(last), past = x < 0 ? x : x > width ? x - width : 0;
    if (!past) return;
    f.look(f.view + (Math.sign(past) * Math.min(120, Math.abs(past) + 20) * f.span) / width / 12);
    move(last);
  }
  function up(e: PointerEvent) {
    const g = grab;
    grab = null;
    if (!g) return;
    if ((g.kind === 'range' || g.kind === 'whole') && !g.moved) {
      f.go(g.at, true);
      f.pick(g.at);
    } else if (g.moved && f.c !== g.base) f.keep(f.c, g.base);
    over = what(where(e), e.clientY - box!.getBoundingClientRect().top);
  }
  function wheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      f.zoomTo(f.zoom * Math.exp(-e.deltaY / 200), timeAt(where(e)));
    } else if (f.zoom > 1 && (e.deltaX || e.shiftKey)) {
      e.preventDefault();
      f.look(f.view + ((e.deltaX || e.deltaY) / width) * f.span);
    }
  }

  // ---- The strip of the whole video

  let holding = false;
  function lookAt(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    f.look(((e.clientX - r.left) / r.width) * f.all - f.span / 2);
  }
  const grips = $derived(f.sel ? f.sel.map((n) => ({ n, c: 'sel' })) : f.cut ? f.cut.filter((n) => n > 0 && n < f.all).map((n) => ({ n, c: 'cut' })) : []);
  const wide = (p: Part) => ((p[1] - p[0]) / f.span) * width;
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="line" role="group" aria-label={t('timeline')} tabindex="0" data-over={over} bind:this={box} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onwheel={wheel}>
  <div class="ruler">{#each ticks as k (k.at)}<span style="left: {pc(k.at)}%">{k.text}</span>{/each}</div>
  <div class="strip">
    <div class="frames" style="height: {tall}px">
      {#each tiles as k (k.src)}<img src={k.src} alt="" draggable="false" style="left: {pc(k.from)}%; width: {((k.to - k.from) / f.span) * 100}%" />{/each}
    </div>
    {#if sound}<canvas bind:this={canvas} style="height: {WAVE}px"></canvas>{/if}
    {#each f.c.cuts.map((c) => ({ c, at: seenPart(c) })) as { c, at: [a, b] }, i (c[0])}
      <div class={['out', i === f.picked && 'picked']} hidden={b <= a} style="left: {a}%; width: {b - a}%">
        {#if wide(c) > 60}<span>{t('takenOut')}{wide(c) > 130 ? `, ${seconds(c[1] - c[0])}` : ''}</span>{/if}
      </div>
    {/each}
    {#each f.c.splits as s (s)}<i class="split" style="left: {pc(s)}%"></i>{/each}
  </div>
  <div class="edge" style="left: {Math.max(0, pc(f.ends[0]))}%; right: {100 - Math.min(100, pc(f.ends[1]))}%"></div>
  {#each [['videoStart', f.ends[0]], ['videoEnd', f.ends[1]]] as const as [name, n] (name)}
    {#if pc(n) > -0.5 && pc(n) < 100.5}<div class={['handle', name]} title={t(name)} style="left: {pc(n)}%"><i></i></div>{/if}
  {/each}
  {#if f.sel}<div class="clip"><div class="sel" style="left: {pc(f.sel[0])}%; width: {((f.sel[1] - f.sel[0]) / f.span) * 100}%"></div></div>{/if}
  {#each grips as g, i (i)}{#if pc(g.n) > -1 && pc(g.n) < 101}<div class={['grip', g.c]} style="left: {pc(g.n)}%"></div>{/if}{/each}
  {#if f.t >= f.view && f.t <= f.view + f.span}<div class="now" style="left: {pc(f.t)}%"></div>{/if}
</div>
<div class="map">
  {#if f.zoom > 1.01}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div title={t('dragView')} onpointerdown={(e) => { holding = true; e.currentTarget.setPointerCapture(e.pointerId); lookAt(e); }} onpointermove={(e) => holding && lookAt(e)} onpointerup={() => (holding = false)}>
      {#each f.c.cuts as c (c[0])}<span class="gone" style="left: {(c[0] / f.all) * 100}%; width: {((c[1] - c[0]) / f.all) * 100}%"></span>{/each}
      <span class="at" style="left: {(f.t / f.all) * 100}%"></span>
      <span class="part" style="left: {(f.view / f.all) * 100}%; width: {(f.span / f.all) * 100}%"></span>
    </div>
  {/if}
</div>

<style>
  .line {
    position: relative;
    /* Room for the handles at both ends. */
    margin: 0 14px;
    height: 116px;
    border-radius: 6px;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .ruler {
    position: absolute;
    inset: 0 0 auto;
    height: 24px;
    overflow: hidden;
    cursor: col-resize;
    color: var(--muted);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }
  .ruler span {
    position: absolute;
    top: 2px;
    height: 22px;
    padding-left: 5px;
    border-left: 1px solid var(--border-strong);
    white-space: nowrap;
  }
  .strip {
    position: absolute;
    inset: 24px 0 0;
    border-radius: 9px;
    background: var(--surface-2);
    overflow: hidden;
    cursor: text;
  }
  .line:is([data-over='from'], [data-over='to'], [data-over='cut-from'], [data-over='cut-to'], [data-over='start'], [data-over='end']),
  .line:is([data-over='from'], [data-over='to'], [data-over='cut-from'], [data-over='cut-to'], [data-over='start'], [data-over='end']) * {
    cursor: ew-resize;
  }
  .line[data-over='whole'],
  .line[data-over='whole'] * {
    cursor: grab;
  }
  .line[data-over='whole']:active,
  .line[data-over='whole']:active * {
    cursor: grabbing;
  }
  .frames {
    position: absolute;
    inset: 0 0 auto;
  }
  img {
    position: absolute;
    top: 0;
    height: 100%;
    border-right: 1px solid rgba(20, 24, 28, 0.35);
    object-fit: cover;
    pointer-events: none;
  }
  canvas {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 100%;
    background: var(--accent-softer);
    color: var(--accent-ink);
  }
  .out {
    --paper: rgba(247, 247, 246, 0.62);
    --lines: rgba(150, 152, 150, 0.75);
    position: absolute;
    top: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: repeating-linear-gradient(135deg, var(--paper) 0 7px, var(--lines) 7px 10px);
    cursor: pointer;
  }
  :global([data-theme='dark']) .out {
    --paper: rgba(23, 25, 28, 0.68);
    --lines: rgba(71, 76, 84, 0.86);
  }
  .out[hidden] {
    display: none;
  }
  .out span {
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--surface);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
  }
  .picked {
    box-shadow: inset 0 0 0 3px var(--danger);
  }
  .split {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 6px;
    margin-left: -3px;
    background: var(--surface);
  }
  .edge {
    position: absolute;
    top: 24px;
    height: 92px;
    border: solid var(--accent);
    border-width: 3px 0;
    pointer-events: none;
  }
  .handle {
    position: absolute;
    top: 24px;
    width: 14px;
    height: 92px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--accent);
    cursor: ew-resize;
  }
  .handle i {
    width: 3px;
    height: 26px;
    border-radius: 2px;
    background: #ffffff;
  }
  .videoStart {
    margin-left: -14px;
    border-radius: 8px 0 0 8px;
  }
  .videoEnd {
    border-radius: 0 8px 8px 0;
  }
  .clip {
    position: absolute;
    inset: 24px 0 0;
    overflow: hidden;
    pointer-events: none;
  }
  .sel {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 4px;
    background: rgba(245, 179, 1, 0.28);
    box-shadow: inset 0 0 0 3px #f5b301;
    pointer-events: none;
  }
  .grip {
    position: absolute;
    top: 48px;
    width: 12px;
    height: 44px;
    margin-left: -6px;
    border: 2px solid #ffffff;
    border-radius: 6px;
    background: #b77900;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
    cursor: ew-resize;
  }
  .grip.cut {
    background: var(--danger);
  }
  .now {
    position: absolute;
    top: 14px;
    bottom: -4px;
    width: 2px;
    margin-left: -1px;
    background: #d43d2a;
    pointer-events: none;
  }
  .now::before {
    content: '';
    position: absolute;
    left: -6px;
    top: -6px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #d43d2a;
  }
  .map {
    height: 16px;
    margin: 7px 14px 0;
  }
  .map div {
    position: relative;
    height: 16px;
    border-radius: 6px;
    background: var(--accent-soft);
    overflow: hidden;
    cursor: grab;
    touch-action: none;
  }
  .map span {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  .gone {
    background: var(--border-strong);
  }
  .at {
    width: 2px;
    background: #d43d2a;
  }
  .part {
    min-width: 10px;
    border: 2px solid var(--accent-line);
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.25);
  }
</style>
