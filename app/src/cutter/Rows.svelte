<script lang="ts">
  // The drawings under the time line: a row for each, as long as the whole video. It is a thick line where the drawing is
  // seen and dotted where it is not, with its points on it. Only those of the selected one can be used.
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import type { Cuts } from './cuts';
  import { pointAt, stops, swapped, type Drawn, type Stop, type Which } from './draws';
  import { keyNear, stands, type Ease } from './motion';
  import type { Film } from './state.svelte';

  /** `time`: a picture as time, with tenths. */
  let { f, time }: { f: Film; time: (n: number) => string } = $props();

  /** So near to a point (in pixels of the screen) it is meant; dragged, a point stops at things nearer than SNAP. */
  const NEAR = 11, SNAP = 7, ROW = 37, OPEN = 64;
  /** How long the end of the line is that shows that it appears slowly. */
  const TAPER = 26;
  let box = $state<HTMLElement>(), all = $state<HTMLElement>(), width = $state(1000);
  const px = (n: number) => ((n - f.view) / f.span) * width;
  const open = $derived(f.c.draws.findIndex((d) => d.s.id === f.pen.sel));
  const topOf = (i: number) => i * ROW + (open >= 0 && i > open ? OPEN - ROW : 0);

  onMount(() => {
    // With a scroll bar beside it, it still has the width of the time line above.
    const o = new ResizeObserver(() => (width = Math.max(1, box!.offsetWidth - 28)));
    o.observe(box!);
    return () => {
      o.disconnect();
      cancelAnimationFrame(panning);
    };
  });

  // The one that is selected comes into sight.
  $effect(() => {
    if (open < 0 || !box) return;
    const top = topOf(open), end = top + OPEN;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (end > box.scrollTop + box.clientHeight) box.scrollTop = end - box.clientHeight;
  });

  const name = ({ s }: Drawn) => ((s.k === 'text' || s.k === 'bubble') && s.t?.trim() ? s.t.trim().split('\n')[0] : s.k === 'step' ? `${t('step')} ${s.t ?? ''}` : t(s.k as Key));
  const nameOf = (p: Stop) => `${p.which === 'out' ? t('disappears') : t('keyName', { n: p.which === 'in' ? 1 : p.which + 1 })}, ${time(p.t)}`;

  // ---- Pointer

  /** `which`: the point that is dragged, or none: then the video follows. `off`: how far from it it was grabbed. */
  let grab: { id: string; which: Which | null; x: number; off: number; base: Cuts; from: Cuts; stops: number[]; moved: boolean } | null = null, last: PointerEvent | null = null, panning = 0;
  /** What is under the pointer on the row of the selected one: a point, or the place of a new one. */
  let under = $state.raw<{ which: Which } | { t: number } | null>(null);
  const where = (e: PointerEvent) => e.clientX - all!.getBoundingClientRect().left;
  const timeAt = (x: number) => Math.max(0, Math.min(f.all - 1, Math.round(f.view + (x / width) * f.span)));

  function find(d: Drawn, x: number): typeof under {
    const near = stops(d, f.all).filter((p) => Math.abs(px(p.t) - x) <= NEAR).sort((a, b) => Math.abs(px(a.t) - x) - Math.abs(px(b.t) - x))[0], at = timeAt(x);
    return near ? { which: near.which } : pointAt(d, at) ? { t: at } : null;
  }
  function down(e: PointerEvent, d: Drawn) {
    if (e.button || (e.target as Element).closest('.float')) return;
    const { id } = d.s, x = where(e);
    // The first click only selects it, so that no point gets on it by mistake.
    if (f.pen.sel !== id || !f.pen.on) return f.pen.choose(id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    f.pen.stopWriting();
    f.clear();
    const hit = find(d, x), base = f.c, others = f.c.draws.filter((q) => q !== d).flatMap((q) => stops(q, f.all).map((p) => p.t));
    const g = { id, which: null as Which | null, x, off: 0, base, from: base, stops: [f.t, ...f.ends, ...f.c.cuts.flat(), ...f.c.splits, ...others], moved: false };
    if (hit && 'which' in hit) {
      g.which = hit.which;
      f.pen.toStop(hit.which);
      g.off = x - px(f.t);
    } else if (hit) {
      const next = pointAt(d, hit.t)!;
      g.which = keyNear(next.keys!, hit.t);
      f.c = g.from = { ...base, draws: swapped(base.draws, id, () => next) };
      f.go(hit.t);
      f.pen.follow();
    } else f.go(timeAt(x));
    grab = g;
    under = g.which === null ? null : { which: g.which };
  }
  function move(e: PointerEvent, d: Drawn) {
    if (!grab) {
      under = f.pen.sel === d.s.id && f.pen.on ? find(d, where(e)) : null;
      return;
    }
    last = e;
    const g = grab, x = where(e), near = (SNAP / width) * f.span;
    if (!g.moved && Math.abs(x - g.x) < 4) return;
    g.moved = true;
    if (g.which === null) f.go(timeAt(x));
    else {
      const at = timeAt(x - g.off), stop = g.stops.reduce((best, s) => (Math.abs(s - at) < Math.abs(best - at) ? s : best), Infinity);
      f.repoint(g.from, g.id, g.which, Math.abs(stop - at) < near ? stop : at);
    }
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
    if (g && f.c !== g.base) f.keep(f.c, g.base);
  }

  // ---- What is written under the line of the selected one

  const eases: Record<Ease, Key> = { soft: 'easeSoft', even: 'easeEven', jump: 'easeJump' };
  /** Between two of its points, as much of it as is in sight: how it moves there. */
  function ways(d: Drawn) {
    const [, b] = d.at;
    return (d.keys ?? []).slice(0, -1).flatMap((k, i) => {
      const from = Math.max(0, px(k.t)), to = Math.min(width, px(Math.min(d.keys![i + 1].t, b)));
      // The first one has its own word under it.
      return k.t < b && to - from > (i ? 60 : 130) ? [{ i, x: (from + to) / 2, still: stands(d, i), name: t(stands(d, i) ? 'rowRest' : eases[k.ease]).toLowerCase() }] : [];
    });
  }
  const ending = (d: Drawn) => {
    const points = stops(d, f.all), p = points[points.length - 1];
    return p.which !== 'out' && width - px(p.t) > 190;
  };
</script>

<div class="rows" role="group" aria-label={t('drawings')} bind:this={box}>
  <!-- There is always room for a selected one: if this became lower when nothing is selected, the picture would grow under the pointer that just began to draw. -->
  <div class="all" bind:this={all} style="width: {width}px; height: {f.c.draws.length * ROW + OPEN - ROW}px">
    {#each f.c.draws as d, i (d.s.id)}
      {const [a, b] = $derived([Math.max(-TAPER, px(d.at[0])), Math.min(width + TAPER, px(d.at[1]))])}
      {const on = $derived(i === open)}
      {const now = $derived(px(f.t))}
      <!-- What is above the red line would be on the name. -->
      {const float = $derived(on && f.pen.on && !f.playing && f.t >= f.view && f.t <= f.view + f.span ? { gone: f.pen.seen && f.pen.stop?.which !== 'in' && f.pen.stop?.which !== 'out' && f.t < f.all - 1, bin: !!f.pen.stop && f.pen.stop.which !== 'in' } : null)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class={{ row: true, on, grabs: on && !!under && 'which' in under, adds: on && !!under && 't' in under }} style="top: {topOf(i)}px"
        onpointerdown={(e) => down(e, d)} onpointermove={(e) => move(e, d)} onpointerup={up} onpointercancel={up} onpointerleave={() => grab || (under = null)}
      >
        <button type="button" class="name" aria-pressed={on} title={name(d)} style="left: {(float?.gone || float?.bin) && now < 130 ? now + 46 : 0}px" onclick={(e) => e.detail || f.pen.choose(d.s.id)}><Icon name={d.s.k as IconName} size={14} /><span>{name(d)}</span></button>
        <i class="none"></i>
        {#if b > 0 && a < width}<i class="seen" style="left: {a}px; width: {b - a}px; --in: {d.in ? Math.min(TAPER, (b - a) / 2) : 0}px; --out: {d.out ? Math.min(TAPER, (b - a) / 2) : 0}px"></i>{/if}
        {#each stops(d, f.all) as p (p.which)}
          {#if px(p.t) > -12 && px(p.t) < width + 12}
            {#if on}
              <button type="button" class={['point', f.pen.stop?.which === p.which && 'picked']} title={nameOf(p)} aria-label={nameOf(p)} style="left: {px(p.t)}px" onclick={(e) => e.detail || f.pen.toStop(p.which)}
              >{#if p.which === 'out'}<Icon name="x" size={12} />{:else}{p.which === 'in' ? 1 : p.which + 1}{/if}</button>
            {:else}<i class={['dot', p.which === 'out' && 'ring']} style="left: {px(p.t)}px"></i>{/if}
          {/if}
        {/each}
        {#if on}
          {#each ways(d) as w (w.i)}<small class={{ still: w.still }} style="left: {w.x}px">{w.name}</small>{/each}
          {#if px(d.at[0]) > -12 && px(d.at[0]) < width}<small class="end" style="left: {Math.max(28, px(d.at[0]))}px">{t('rowIn')}</small>{/if}
          {#if d.at[1] < f.all && px(d.at[1]) > 0 && px(d.at[1]) < width + 12}<small class="end" style="left: {Math.min(width - 22, px(d.at[1] - 1))}px">{t('rowOut')}</small>{/if}
          {#if ending(d)}<small class="still" style="right: 0; transform: none">{t('rowEnd')}</small>{/if}
          {#if under && 't' in under}<i class="new" style="left: {px(under.t)}px"><Icon name="plus" size={12} /></i><small class="tip" style="left: {Math.max(80, Math.min(width - 80, px(under.t)))}px">{t('keyNew', { at: time(under.t) })}</small>{/if}
          {#if float && (float.gone || float.bin)}
            <span class="float" style="left: {Math.max(14, Math.min(width - 28, now))}px">
              {#if float.gone}<button type="button" aria-label={t('goneHere')} title="{t('goneHere')} (E)" onclick={() => f.pen.disappear()}><Icon name="gone" size={15} /></button>{/if}
              {#if float.bin}<button type="button" aria-label={t('keyRemove')} title="{t('keyRemove')} (Del)" onclick={() => f.pen.removeStop()}><Icon name="trash" size={15} /></button>{/if}
            </span>
          {/if}
        {/if}
      </div>
    {/each}
    {#each f.c.cuts as [a, b] (a)}{#if px(b) > 0 && px(a) < width}<i class="out" style="left: {Math.max(0, px(a))}px; width: {Math.min(width, px(b)) - Math.max(0, px(a))}px"></i>{/if}{/each}
    {#if f.t >= f.view && f.t <= f.view + f.span}<i class="now" style="left: {px(f.t)}px"></i>{/if}
  </div>
</div>

<style>
  .rows {
    margin-top: 6px;
    /* As the time line above, with room for a point at its very beginning. */
    padding: 0 14px;
    /* Four rows, and a bit of the next one shows that there are more. */
    max-height: 185px;
    overflow: hidden auto;
    scrollbar-width: thin;
  }
  /* On a lower window the picture needs the room. */
  @media (max-height: 800px) {
    .rows {
      max-height: 111px;
    }
  }
  @media (max-height: 640px) {
    .rows {
      max-height: 72px;
    }
  }
  .all {
    position: relative;
  }
  .row {
    position: absolute;
    left: -14px;
    right: -14px;
    height: 37px;
    padding: 0 14px;
    border-radius: 9px;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    --blue: #2563eb;
    --word: light-dark(#1d4fd7, #8fb1ff);
    --band: color-mix(in srgb, #2563eb 10%, var(--surface));
    --y: 26px;
  }
  .row > * {
    margin-left: 14px;
  }
  .row:hover {
    background: var(--surface-2);
  }
  .row.on {
    height: 64px;
    background: var(--band);
    cursor: default;
    --y: 33px;
  }
  .row.grabs {
    cursor: ew-resize;
  }
  .row.adds {
    cursor: copy;
  }
  .name {
    position: absolute;
    top: 1px;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 260px;
    height: 20px;
    padding: 0;
    border: 0;
    background: transparent;
    font-size: 12.5px;
    white-space: nowrap;
    cursor: pointer;
  }
  .on .name {
    font-weight: 600;
  }
  .name :global(svg) {
    flex: none;
  }
  .name span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  i {
    position: absolute;
    pointer-events: none;
  }
  .none {
    left: 0;
    right: 14px;
    top: var(--y);
    border-top: 2px dotted var(--border-strong);
    margin-top: -1px;
  }
  .seen {
    top: calc(var(--y) - 2px);
    height: 4px;
    background: var(--blue);
    opacity: 0.5;
    clip-path: polygon(0 50%, var(--in) 0, calc(100% - var(--out)) 0, 100% 50%, calc(100% - var(--out)) 100%, var(--in) 100%);
  }
  .on .seen {
    opacity: 1;
  }
  .dot {
    top: calc(var(--y) - 4px);
    width: 8px;
    height: 8px;
    margin-left: 10px;
    border-radius: 50%;
    background: var(--blue);
  }
  .ring {
    border: 2px solid var(--blue);
    background: var(--surface);
  }
  .point,
  .new {
    position: absolute;
    z-index: 2;
    top: calc(var(--y) - 10px);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    margin-left: 4px;
    padding: 0;
    border: 2px solid var(--blue);
    border-radius: 50%;
    background: #ffffff;
    color: #1d4fd7;
    font-size: 11.5px;
    font-weight: 700;
    line-height: 1;
    cursor: ew-resize;
  }
  .point.picked {
    background: var(--blue);
    color: #ffffff;
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.28);
  }
  .new {
    border-style: dashed;
  }
  small {
    position: absolute;
    top: 46px;
    /* The red line is behind it. */
    z-index: 2;
    padding: 0 3px;
    border-radius: 4px;
    background: var(--band);
    color: var(--word);
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
    pointer-events: none;
    transform: translateX(-50%);
  }
  small.still {
    color: var(--muted);
  }
  .end {
    font-weight: 600;
  }
  .row small[style*='right'] {
    margin: 0 14px 0 0;
  }
  small.tip {
    z-index: 3;
    top: 45px;
    padding: 1px 8px;
    border-radius: 7px;
    background: #141414;
    color: #ffffff;
    font-weight: 600;
  }
  .float {
    position: absolute;
    z-index: 3;
    top: -1px;
    display: flex;
    border-radius: 7px;
    background: #26282b;
    box-shadow: 0 2px 8px rgba(20, 20, 20, 0.25);
    transform: translateX(-50%);
  }
  .float button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: #ffffff;
  }
  .float button:hover {
    background: rgba(255, 255, 255, 0.2);
  }
  .out {
    top: 0;
    bottom: 0;
    background: repeating-linear-gradient(135deg, var(--surface) 0 7px, var(--border-strong) 7px 10px);
    opacity: 0.45;
  }
  .now {
    z-index: 1;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: #d43d2a;
  }
</style>
