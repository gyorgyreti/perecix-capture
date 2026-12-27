<script lang="ts">
  // The drawings under the time line: a strip for each, as long as it is seen. Its ends and the whole of it can be dragged.
  // The selected one, if it moves, has its points and the sections between them in a second row.
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import type { Cuts } from './cuts';
  import { rows, type Drawn } from './draws';
  import { stands, type Ease, type Key as Stop } from './motion';
  import type { Film } from './state.svelte';

  let { f }: { f: Film } = $props();

  const NEAR = 8, SNAP = 7, ROW = 27, MORE = 24;
  let box = $state<HTMLElement>(), width = $state(1000);
  const px = (n: number) => ((n - f.view) / f.span) * width;
  const place = $derived(rows(f.c.draws)), open = $derived(f.pen.keys ? place.get(f.pen.sel!)! : -1);
  const high = $derived((Math.max(0, ...place.values()) + 1) * ROW + (open < 0 ? 0 : MORE));
  const topOf = (row: number) => row * ROW + (open >= 0 && row > open ? MORE : 0);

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
    const top = topOf(i), end = top + ROW + (open === i ? MORE : 0);
    if (top < box.scrollTop) box.scrollTop = top;
    else if (end > box.scrollTop + box.clientHeight) box.scrollTop = end - box.clientHeight;
  });

  const name = ({ s }: Drawn) => ((s.k === 'text' || s.k === 'bubble') && s.t?.trim() ? s.t.trim().split('\n')[0] : s.k === 'step' ? `${t('step')} ${s.t ?? ''}` : t(s.k as Key));

  // ---- Pointer

  type How = 0 | 1 | 'whole';
  /** `key`: which of its points is dragged, or -1. */
  let grab: { id: string; how: How; key: number; x: number; at: number; base: Cuts; stops: number[]; moved: boolean } | null = null, last: PointerEvent | null = null, panning = 0;
  let over = $state<How>('whole');
  const where = (e: PointerEvent) => e.clientX - box!.getBoundingClientRect().left;
  const timeAt = (x: number) => f.view + (x / width) * f.span;

  function what({ at }: Drawn, x: number): How {
    // Something always stays between the two ends of a short one, to move it by.
    const [a, b] = at.map(px), inside = Math.min(NEAR, (b - a) / 3);
    return x <= a + inside ? 0 : x >= b - inside ? 1 : 'whole';
  }
  /** On its strip, on one of its points (`key`), or on the section that begins with one (`section`). */
  function down(e: PointerEvent, d: Drawn, key = -1, section = -1) {
    if (e.button) return;
    const x = where(e), now = f.t, { id } = d.s;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (key >= 0) f.pen.toKey(id, key);
    else if (section >= 0) f.pen.toSection(id, section);
    else f.pen.choose(id);
    const others = f.c.draws.filter((q) => q !== d).flatMap((q) => [...q.at, ...(q.keys ?? []).map((k) => k.t)]);
    const how = key >= 0 || section >= 0 ? 'whole' : (over = what(d, x));
    grab = { id, how, key, x, at: timeAt(x), base: f.c, stops: [now, ...f.ends, ...f.c.cuts.flat(), ...f.c.splits, ...others], moved: false };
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
    if (g.key >= 0) f.rekey(g.base, g.id, g.key, snapped(timeAt(x), g.stops, near));
    else if (g.how === 'whole') f.retime(g.base, g.id, 'whole', timeAt(x) - g.at, g.stops, near);
    else f.retime(g.base, g.id, g.how, snapped(timeAt(x), g.stops, near));
    f.pen.follow();
    // At the edge of a zoomed time line it goes on by itself.
    if (f.zoom > 1 && (x < 0 || x > width) && !panning) panning = requestAnimationFrame(() => pan(d));
  }
  function snapped(now: number, stops: number[], near: number) {
    const stop = stops.reduce((best, s) => (Math.abs(s - now) < Math.abs(best - now) ? s : best), Infinity);
    return Math.round(Math.abs(stop - now) < near ? stop : now);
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

  // ---- The points of the selected one

  const eases: Record<Ease, Key> = { soft: 'easeSoft', even: 'easeEven', jump: 'easeJump' };
  const seen = ({ at }: Drawn, k: Stop) => k.t >= at[0] && k.t < at[1];
  /** The sections between its points, as much of them as is on the strip and in sight. */
  const sections = (d: Drawn) => d.keys!.slice(0, -1).flatMap((k, i) => {
    const a = Math.max(0, px(Math.max(k.t, d.at[0]))), b = Math.min(width, px(Math.min(d.keys![i + 1].t, d.at[1]))), rest = stands(d, i);
    return b > a ? [{ i, a, b, rest, jump: k.ease === 'jump', name: t(rest ? 'easeNone' : eases[k.ease]) }] : [];
  });
</script>

<div class={['strips', open >= 0 && 'more']} role="group" aria-label={t('drawings')} bind:this={box}>
  <div class="all" style="width: {width}px; height: {high}px">
    {#each f.c.draws as d (d.s.id)}
      {const [a, b] = $derived(d.at.map(px))}
      {const top = $derived(topOf(place.get(d.s.id)!))}
      {const moves = $derived(!!d.keys && f.pen.sel === d.s.id)}
      {#if b > 0 && a < width}
        <!-- Its name stays in sight if its beginning is not. -->
        <button
          type="button" class={{ strip: true, on: f.pen.sel === d.s.id, moves }} title={name(d)} data-over={over}
          style="left: {a}px; width: {Math.max(4, b - a)}px; top: {top}px; padding-left: {Math.max(0, -a) + 11}px; --ink: {d.s.c ?? '#141414'}"
          onpointerdown={(e) => down(e, d)} onpointermove={(e) => move(e, d)} onpointerup={up} onpointercancel={up} onclick={(e) => e.detail || f.pen.choose(d.s.id)}
        >{#if b - a > 34}<Icon name={d.s.k as IconName} size={14} />{/if}{#if b - a > 60}<span>{name(d)}</span>{/if}</button>
        {#if moves}
          {#each sections(d) as s (s.i)}
            {const label = $derived(`${t('sectionName', { a: s.i + 1, b: s.i + 2 })}: ${s.name}`)}
            <button
              type="button" class={['section', s.rest && 'rest', s.jump && 'jump', f.pen.section === s.i && 'picked']} title={label} aria-label={label} style="left: {s.a}px; width: {s.b - s.a}px; top: {top + 23}px"
              onpointerdown={(e) => down(e, d, -1, s.i)} onpointermove={(e) => grab && move(e, d)} onpointerup={up} onpointercancel={up} onclick={(e) => e.detail || f.pen.toSection(d.s.id, s.i)}
            >{#if s.b - s.a > 90}<span>{s.name}</span>{/if}</button>
          {/each}
          {#each d.keys! as k, i (i)}
            {#if seen(d, k) && px(k.t) > -12 && px(k.t) < width + 12}
              {const label = $derived(t('keyName', { n: i + 1 }))}
              <button
                type="button" class={['key', f.pen.key === i && 'picked']} title={label} aria-label={label} style="left: {Math.max(8, Math.min(width - 8, px(k.t)))}px; top: {top + 22}px"
                onpointerdown={(e) => down(e, d, i)} onpointermove={(e) => grab && move(e, d)} onpointerup={up} onpointercancel={up} onclick={(e) => e.detail || f.pen.toKey(d.s.id, i)}
              ><i></i></button>
            {/if}
          {/each}
        {:else}
          {#each d.keys ?? [] as k (k.t)}{#if seen(d, k) && px(k.t) > a + 9}<i class="dot" style="left: {px(k.t)}px; top: {top + 8}px"></i>{/if}{/each}
        {/if}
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
  .more {
    max-height: 118px;
  }
  /* On a lower window the picture needs the room. */
  @media (max-height: 720px) {
    .strips {
      max-height: 40px;
    }
    .more {
      max-height: 64px;
    }
  }
  .all {
    position: relative;
    overflow: hidden;
  }
  .strip {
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
  .strip.moves {
    height: 48px;
    padding-bottom: 24px;
  }
  .strip[data-over='0'],
  .strip[data-over='1'] {
    cursor: ew-resize;
  }
  .strip[data-over='whole']:active {
    cursor: grabbing;
  }
  /* A line from point to point. */
  .section {
    position: absolute;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: linear-gradient(#2563eb, #2563eb) center / 100% 3px no-repeat;
    color: var(--accent-ink);
    font-size: 12px;
    line-height: 17px;
    overflow: hidden;
    white-space: nowrap;
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .section.jump {
    background: repeating-linear-gradient(90deg, #2563eb 0 3px, transparent 3px 8px) center / 100% 3px no-repeat;
  }
  .section.rest {
    background: linear-gradient(var(--border-strong), var(--border-strong)) center / 100% 1px no-repeat;
    color: var(--muted);
  }
  .section span {
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--surface-2);
  }
  .section:hover,
  .section.picked {
    box-shadow: inset 0 0 0 1px #2563eb;
  }
  .section.picked {
    background-color: rgba(37, 99, 235, 0.16);
  }
  .key {
    position: absolute;
    z-index: 1;
    width: 24px;
    height: 24px;
    margin-left: -12px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: ew-resize;
    touch-action: none;
  }
  .key i,
  .dot {
    border-radius: 2px;
    transform: rotate(45deg);
  }
  .key i {
    inset: 5.5px;
    border: 2px solid #2563eb;
    background: #ffffff;
  }
  .key.picked i {
    background: #2563eb;
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.28);
  }
  .strip :global(svg) {
    flex: none;
  }
  .on {
    border-color: #2563eb;
    outline: 1px solid #2563eb;
    outline-offset: -2px;
    font-weight: 600;
  }
  .strip span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  i {
    position: absolute;
    top: 0;
    bottom: 0;
    pointer-events: none;
  }
  .dot {
    width: 8px;
    height: 8px;
    margin-left: -4px;
    background: #2563eb;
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
