<script lang="ts">
  // The drawings under the time line: a strip for each, as long as it is seen. Its ends and the whole of it can be dragged.
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import type { Cuts } from './cuts';
  import { rows, type Drawn } from './draws';
  import type { Film } from './state.svelte';

  let { f }: { f: Film } = $props();

  const NEAR = 8, SNAP = 7, ROW = 27;
  let box = $state<HTMLElement>(), width = $state(1000);
  const px = (n: number) => ((n - f.view) / f.span) * width;
  const place = $derived(rows(f.c.draws)), high = $derived(Math.max(0, ...place.values()) + 1);

  onMount(() => {
    // With a scroll bar beside it, it still has the width of the time line above.
    const o = new ResizeObserver(() => (width = box!.offsetWidth || 1));
    o.observe(box!);
    return () => {
      o.disconnect();
      cancelAnimationFrame(panning);
    };
  });

  // The one that is selected comes into sight.
  $effect(() => {
    const i = f.pen.sel && place.get(f.pen.sel);
    if (typeof i !== 'number' || !box) return;
    if (i * ROW < box.scrollTop) box.scrollTop = i * ROW;
    else if ((i + 1) * ROW > box.scrollTop + box.clientHeight) box.scrollTop = (i + 1) * ROW - box.clientHeight;
  });

  const name = ({ s }: Drawn) => ((s.k === 'text' || s.k === 'bubble') && s.t?.trim() ? s.t.trim().split('\n')[0] : s.k === 'step' ? `${t('step')} ${s.t ?? ''}` : t(s.k as Key));

  // ---- Pointer

  type How = 0 | 1 | 'whole';
  let grab: { id: string; how: How; x: number; at: number; base: Cuts; stops: number[]; moved: boolean } | null = null, last: PointerEvent | null = null, panning = 0;
  let over = $state<How>('whole');
  const where = (e: PointerEvent) => e.clientX - box!.getBoundingClientRect().left;
  const timeAt = (x: number) => f.view + (x / width) * f.span;

  function what({ at }: Drawn, x: number): How {
    // Something always stays between the two ends of a short one, to move it by.
    const [a, b] = at.map(px), inside = Math.min(NEAR, (b - a) / 3);
    return x <= a + inside ? 0 : x >= b - inside ? 1 : 'whole';
  }
  function down(e: PointerEvent, d: Drawn) {
    if (e.button) return;
    const x = where(e);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    f.pen.choose(d.s.id);
    const others = f.c.draws.filter((q) => q !== d).flatMap((q) => q.at);
    grab = { id: d.s.id, how: (over = what(d, x)), x, at: timeAt(x), base: f.c, stops: [f.t, ...f.ends, ...f.c.cuts.flat(), ...f.c.splits, ...others], moved: false };
  }
  function move(e: PointerEvent, d: Drawn) {
    if (!grab) {
      over = what(d, where(e));
      return;
    }
    last = e;
    const g = grab, x = where(e), near = (SNAP / width) * f.span;
    if (!g.moved && Math.abs(x - g.x) < 4) return;
    g.moved = true;
    if (g.how === 'whole') f.retime(g.base, g.id, 'whole', timeAt(x) - g.at, g.stops, near);
    else {
      const now = timeAt(x), stop = g.stops.reduce((best, s) => (Math.abs(s - now) < Math.abs(best - now) ? s : best), Infinity);
      f.retime(g.base, g.id, g.how, Math.round(Math.abs(stop - now) < near ? stop : now));
    }
    f.pen.follow();
    // At the edge of a zoomed time line it goes on by itself.
    if (f.zoom > 1 && (x < 0 || x > width) && !panning) panning = requestAnimationFrame(() => pan(d));
  }
  function pan(d: Drawn) {
    panning = 0;
    if (!grab || !last) return;
    const x = where(last), past = x < 0 ? x : x > width ? x - width : 0;
    if (!past) return;
    f.look(f.view + (Math.sign(past) * Math.min(120, Math.abs(past) + 20) * f.span) / width / 12);
    move(last, d);
  }
  function up() {
    const g = grab;
    grab = null;
    if (g?.moved && f.c !== g.base) f.keep(f.c, g.base);
  }
</script>

<div class="strips" role="group" aria-label={t('drawings')} bind:this={box}>
  <div class="all" style="width: {width}px; height: {high * ROW}px">
    {#each f.c.draws as d (d.s.id)}
      {const [a, b] = $derived(d.at.map(px))}
      {#if b > 0 && a < width}
        <!-- Its name stays in sight if its beginning is not. -->
        <button
          type="button" class={{ on: f.pen.sel === d.s.id }} title={name(d)} data-over={over}
          style="left: {a}px; width: {Math.max(4, b - a)}px; top: {place.get(d.s.id)! * ROW}px; padding-left: {Math.max(0, -a) + 11}px; --ink: {d.s.c ?? '#141414'}"
          onpointerdown={(e) => down(e, d)} onpointermove={(e) => move(e, d)} onpointerup={up} onpointercancel={up} onclick={(e) => e.detail || f.pen.choose(d.s.id)}
        >{#if b - a > 34}<Icon name={d.s.k as IconName} size={14} />{/if}{#if b - a > 60}<span>{name(d)}</span>{/if}</button>
      {/if}
    {/each}
    {#each f.c.cuts as [a, b] (a)}{#if px(b) > 0 && px(a) < width}<i class="out" style="left: {px(a)}px; width: {px(b) - px(a)}px"></i>{/if}{/each}
    {#if f.t >= f.view && f.t <= f.view + f.span}<i class="now" style="left: {px(f.t)}px"></i>{/if}
  </div>
</div>

<style>
  .strips {
    /* As the time line above. */
    margin: 6px 14px 0;
    /* Three rows, and half of the next one shows that there are more. */
    max-height: 94px;
    overflow: hidden auto;
    scrollbar-width: thin;
  }
  /* On a lower window the picture needs the room. */
  @media (max-height: 720px) {
    .strips {
      max-height: 40px;
    }
  }
  .all {
    position: relative;
    overflow: hidden;
  }
  button {
    position: absolute;
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--border-strong);
    border-radius: 7px;
    background: var(--surface-2);
    box-shadow: inset 4px 0 0 var(--ink);
    display: flex;
    align-items: center;
    gap: 6px;
    overflow: hidden;
    font-size: 12.5px;
    white-space: nowrap;
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  button[data-over='0'],
  button[data-over='1'] {
    cursor: ew-resize;
  }
  button[data-over='whole']:active {
    cursor: grabbing;
  }
  button :global(svg) {
    flex: none;
  }
  .on {
    border-color: #2563eb;
    outline: 1px solid #2563eb;
    outline-offset: -2px;
    font-weight: 600;
  }
  span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  i {
    position: absolute;
    top: 0;
    bottom: 0;
    pointer-events: none;
  }
  .out {
    background: repeating-linear-gradient(135deg, var(--surface) 0 7px, var(--border-strong) 7px 10px);
    opacity: 0.6;
  }
  .now {
    width: 2px;
    margin-left: -1px;
    background: #d43d2a;
  }
</style>
