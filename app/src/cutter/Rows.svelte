<script lang="ts">
  // The drawings under the time line: a row for each, as long as the whole video. It is a thick line where the drawing is
  // seen and dotted where it is not, with its points on it. Only those of the selected one can be used.
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import type { Cuts } from './cuts';
  import { behind, pointAt, stops, swapped, type Drawn, type Stop, type Which } from './draws';
  import EaseMenu from './EaseMenu.svelte';
  import { goesOn, keyNear, lasts, stands, type Ease } from './motion';
  import { longer } from './pen.svelte';
  import type { Film } from './state.svelte';

  /** `time`: a picture as time, with tenths. `seconds`: how long so many pictures are. */
  let { f, time, seconds }: { f: Film; time: (n: number) => string; seconds: (n: number) => string } = $props();

  /** So near to a point (in pixels of the screen) it is meant; dragged, a point stops at things nearer than SNAP. */
  const NEAR = 11, SNAP = 7, ROW = 37, OPEN = 64;
  /** How long the end of the line is that shows that it appears slowly. */
  const TAPER = 26;
  let box = $state<HTMLElement>(), all = $state<HTMLElement>(), width = $state(1000);
  const px = (n: number) => ((n - f.view) / f.span) * width;
  /** Where a point is: the end of the video is behind its last picture. */
  const xOf = (p: Stop, d: Drawn) => px(p.which === 'out' && d.at[1] === f.all ? f.all : p.t);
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

  /** What is clicked does not get the focus, so that the space bar still plays the video. */
  const unfocused = (e: MouseEvent) => e.preventDefault();
  /** `which`: the point that is dragged, or none: then the video follows. `off`: how far from it it was grabbed. */
  let grab: { id: string; which: Which | null; x: number; off: number; base: Cuts; from: Cuts; stops: number[]; moved: boolean } | null = null, last: PointerEvent | null = null, panning = 0;
  /** What is under the pointer on the row of the selected one: a point, or the place of a new one. */
  let under = $state.raw<{ which: Which } | { t: number } | null>(null);
  const where = (e: PointerEvent) => e.clientX - all!.getBoundingClientRect().left;
  const timeAt = (x: number) => Math.max(0, Math.min(f.all - 1, Math.round(f.view + (x / width) * f.span)));

  function find(d: Drawn, x: number): typeof under {
    const near = stops(d, f.all).filter((p) => Math.abs(xOf(p, d) - x) <= NEAR).sort((a, b) => Math.abs(xOf(a, d) - x) - Math.abs(xOf(b, d) - x))[0], at = timeAt(x);
    return near ? { which: near.which } : pointAt(d, at) ? { t: at } : null;
  }
  function down(e: PointerEvent, d: Drawn) {
    if (e.button) return;
    (document.activeElement as HTMLElement | null)?.blur();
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
      g.off = x - xOf(stops(d, f.all).find((p) => p.which === hit.which)!, d);
      f.pen.toStop(hit.which);
    } else if (hit) {
      const next = pointAt(d, hit.t)!;
      g.which = keyNear(next.keys!, hit.t);
      f.c = g.from = { ...base, draws: swapped(base.draws, id, () => next) };
      f.pen.toStop(g.which);
    } else {
      f.pen.leaveStop();
      f.go(timeAt(x));
    }
    held = g.which !== null;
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
    held = false;
    // Only a click asks for its settings.
    if (g?.moved) f.pen.leaveStop();
    if (g && f.c !== g.base) f.keep(f.c, g.base);
  }

  // ---- What is written under the line of the selected one, and the settings of the point that is picked

  const eases: Record<Ease, Key> = { soft: 'easeSoft', even: 'easeEven', jump: 'easeJump', accelerate: 'easeFast', decelerate: 'easeSlow', spring: 'easeSpring', bounce: 'easeBounce', shake: 'easeShake' };
  const pencil = document.createElement('canvas').getContext('2d')!;
  /** How wide a word is there, with some room beside it. */
  const wide = (word: string) => {
    pencil.font = `600 12px ${getComputedStyle(document.body).fontFamily}`;
    return pencil.measureText(word).width + 8;
  };
  const keyOf = (which: Which) => (which === 'in' ? 0 : (which as number));
  /** From each point to the next one: what happens there, and where that can be written. A word that has no room is left out: the settings of the point tell it too. */
  const parts = (d: Drawn) => {
    const l = stops(d, f.all);
    return l.slice(0, -1).map((p, n) => {
      const i = keyOf(p.which), from = Math.max(0, px(p.t)), to = Math.min(width, xOf(l[n + 1], d)), word = t(stands(d, i) ? 'rowRest' : eases[d.keys![i].ease]).toLowerCase();
      return { which: p.which, from, to, word, fits: to - from >= wide(word) };
    });
  };
  const stop = $derived(f.pen.on ? f.pen.stop : null);
  let scrolled = $state(0), high = $state(0), barWide = $state(0), held = $state(false);
  /** Where the settings are: above the point, and not beyond the window. Not while the point is dragged. */
  const bar = $derived.by(() => {
    const d = f.c.draws[open];
    if (!stop || !d || held) return null;
    const x = xOf(stop, d) + 14, y = topOf(open) - scrolled + 33;
    if (x < 0 || x > width + 28 || y < 8 || y > high + 8) return null;
    return { d, which: stop.which, x, top: y - 21, left: Math.max(0, Math.min(width + 28 - barWide, x - barWide / 2)) };
  });
  /** `2 → 3`, the part that has the other colour. */
  const nameOfPart = (d: Drawn, which: Which) => `${keyOf(which) + 1} → ${goesOn(d, keyOf(which)) ? keyOf(which) + 2 : '✕'}`;
</script>

<!-- A click anywhere else puts the settings of the point away. -->
<svelte:window onpointerdown={(e) => (e.target as Element).closest?.('.point-bar, .row.on') || f.pen.leaveStop()} />

{#snippet choice(name: Key, all: [string | undefined, Key][], now: string | undefined, pick: (v: string | undefined) => void)}
  <span class="group" role="group" aria-label={t(name)}>{#each all as [v, text] (text)}<button type="button" aria-pressed={now === v} onclick={() => pick(v)}>{t(text)}</button>{/each}</span>
{/snippet}
{#snippet long(d: Drawn, side: 'in' | 'out')}
  {const now = $derived(lasts(d, side))}
  <span class="group long"><button type="button" aria-label={t('shorter')} title={t('shorter')} disabled={longer(d, side, -1) === now} onclick={() => f.pen.last(side, -1)}>−</button><output>{seconds(now)}</output><button type="button" aria-label={t('longer')} title={t('longer')} disabled={longer(d, side, 1) === now} onclick={() => f.pen.last(side, 1)}>+</button></span>
{/snippet}

<div class="box">
<div class="rows" role="group" aria-label={t('drawings')} bind:this={box} bind:clientHeight={high} onscroll={() => (scrolled = box!.scrollTop)}>
  <!-- There is always room for a selected one: if this became lower when nothing is selected, the picture would grow under the pointer that just began to draw. -->
  <div class="all" bind:this={all} style="width: {width}px; height: {f.c.draws.length * ROW + OPEN - ROW}px">
    {#each f.c.draws as d, i (d.s.id)}
      {const [a, b] = $derived([Math.max(-TAPER, px(d.at[0])), Math.min(width + TAPER, px(d.at[1]))])}
      {const on = $derived(i === open)}
      {const tapers = $derived(`--in: ${d.in ? Math.min(TAPER, (b - a) / 2) : 0}px; --out: ${d.out ? Math.min(TAPER, (b - a) / 2) : 0}px`)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class={{ row: true, on, grabs: on && !!under && 'which' in under, adds: on && !!under && 't' in under }} style="top: {topOf(i)}px"
        onmousedown={unfocused} onpointerdown={(e) => down(e, d)} onpointermove={(e) => move(e, d)} onpointerup={up} onpointercancel={up} onpointerleave={() => grab || (under = null)}
      >
        <button type="button" class="name" aria-pressed={on} title={name(d)} onclick={(e) => e.detail || f.pen.choose(d.s.id)}><Icon name={d.s.k as IconName} size={14} /><span>{name(d)}</span></button>
        <i class="none"></i>
        {#if b > 0 && a < width}<i class="seen" style="left: {a}px; width: {b - a}px; {tapers}"></i>{/if}
        {#if on}
          {#each parts(d) as p (p.which)}
            {const now = $derived(stop?.which === p.which)}
            {#if p.to > p.from}
              <!-- The same line in another colour, only between its two points. -->
              {#if now}<i class="seen now-part" style="left: {a}px; width: {b - a}px; {tapers}; --from: {p.from - a}px; --to: {b - p.to}px"></i>{/if}
              {#if p.fits}<small class={{ lit: now }} style="left: {(p.from + p.to) / 2}px">{p.word}</small>{/if}
            {/if}
          {/each}
          {#each behind(d, f.all) as k (k)}{#if px(d.keys![k].t) < width + 12}<i class="point behind" style="left: {px(d.keys![k].t)}px">{k + 1}</i>{/if}{/each}
        {/if}
        {#each stops(d, f.all) as p (p.which)}
          {const x = $derived(xOf(p, d))}
          {#if x > -12 && x < width + 12}
            {#if on}
              <button type="button" class={['point', stop?.which === p.which && 'picked']} title={nameOf(p)} aria-label={nameOf(p)} style="left: {x}px" onclick={(e) => e.detail || f.pen.toStop(p.which)}
              >{#if p.which === 'out'}<Icon name="x" size={12} />{:else}{keyOf(p.which) + 1}{/if}</button>
            {:else}<i class={['dot', p.which === 'out' && 'ring']} style="left: {x}px"></i>{/if}
          {/if}
        {/each}
        {#if on}
          <!-- Before the first point and behind the last one, so that they leave the room between the points to the others. -->
          {#if px(d.at[0]) > wide(t('rowIn')) && px(d.at[0]) < width}<small class="end before" style="left: {px(d.at[0])}px">{t('rowIn')}</small>{/if}
          {#if d.at[1] < f.all && px(d.at[1]) > -6 && px(d.at[1]) < width - wide(t('rowOut')) - 6}<small class="end after" style="left: {px(d.at[1] - 1)}px">{t('rowOut')}</small>{/if}
          {#if under && 't' in under}<i class="new" style="left: {px(under.t)}px"><Icon name="plus" size={12} /></i><small class="tip" style="left: {Math.max(56, Math.min(width - 56, px(under.t)))}px">{t('keyNew', { at: time(under.t) })}</small>{/if}
        {/if}
      </div>
    {/each}
    {#each f.c.cuts as [a, b] (a)}{#if px(b) > 0 && px(a) < width}<i class="out" style="left: {Math.max(0, px(a))}px; width: {Math.min(width, px(b)) - Math.max(0, px(a))}px"></i>{/if}{/each}
    {#if f.t >= f.view && f.t <= f.view + f.span}<i class="now" style="left: {px(f.t)}px"></i>{/if}
  </div>
</div>
{#if bar}
  {const { d, which } = $derived(bar)}
  {const hides = $derived(d.s.k === 'cover')}
  {const both = $derived(which === 'in' && !hides)}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div onmousedown={unfocused} class={['point-bar', both && 'both']} role="toolbar" aria-label={t('pointSettings')} bind:offsetWidth={barWide} style="top: {bar.top}px; left: {bar.left}px; --at: {bar.x - bar.left}px">
    {#if both}
      <b>{t('appears')}</b>
      <div>{@render choice('appears', [[undefined, 'atOnce'], ['fade', 'fading'], ...(d.s.k === 'arrow' ? [['draw', 'beingDrawn'] as ['draw', Key]] : [])], d.in, (v) => f.pen.setIn(v as 'fade'))}{#if d.in}{@render long(d, 'in')}{/if}</div>
    {/if}
    {#if which === 'out'}
      <b>{t('disappears')}</b>
      {#if hides}<span class="rest" title={t('coverAtOnce')}>{t('atOnce').toLowerCase()}</span>
      {:else}<div>{@render choice('disappears', [[undefined, 'atOnce'], ['fade', 'fading']], d.out, (v) => f.pen.setOut(v as 'fade'))}{#if d.out}{@render long(d, 'out')}{/if}</div>{/if}
    {:else}
      <b class="part">{nameOfPart(d, which)}</b>
      <div>{#if stands(d, keyOf(which))}<span class="rest">{t('rowRest')}</span>{:else}<EaseMenu {eases} cover={hides} value={d.keys![keyOf(which)].ease} pick={(e) => f.pen.setEase(e)} />{/if}
        {#if which !== 'in'}<button type="button" class="bin" aria-label={t('keyRemove')} title="{t('keyRemove')} (Del)" onclick={() => f.pen.removeStop()}><Icon name="trash" size={16} /></button>{/if}</div>
    {/if}
  </div>
{/if}
</div>

<style>
  .box {
    position: relative;
    margin-top: 6px;
  }
  .rows {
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
    --amber: #e08a00;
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
    left: 0;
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
  .row .now-part {
    background: linear-gradient(var(--amber) 0 0) no-repeat var(--from) 0 / calc(100% - var(--from) - var(--to)) 100%;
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
  .point.picked {
    z-index: 3;
  }
  .point.behind {
    z-index: 1;
    opacity: 0.45;
    font-style: normal;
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
  small.lit {
    color: light-dark(#8a5300, #f7b13c);
    font-weight: 600;
  }
  small.end {
    color: inherit;
    font-weight: 600;
  }
  .before {
    transform: translateX(-100%);
  }
  .after {
    transform: translateX(6px);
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
  .point-bar {
    position: absolute;
    z-index: 20;
    display: grid;
    grid-template-columns: auto auto;
    align-items: center;
    gap: 6px 12px;
    width: max-content;
    padding: 5px 6px 5px 12px;
    border-radius: 10px;
    background: #26282b;
    /* Its edge is seen in the dark theme too. */
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.16), 0 4px 16px rgba(20, 20, 20, 0.3);
    color: #ffffff;
    font-size: 13px;
    transform: translateY(-100%);
  }
  .point-bar::after {
    content: '';
    position: absolute;
    top: 100%;
    left: clamp(12px, var(--at), calc(100% - 12px));
    margin-left: -7px;
    border: 7px solid transparent;
    border-bottom: 0;
    border-top-color: #26282b;
  }
  .point-bar div {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .point-bar .part {
    color: #f7b13c;
  }
  .rest {
    padding: 0 8px 0 0;
    color: #d3d5d7;
    line-height: 30px;
  }
  .group {
    display: flex;
    border-radius: 7px;
    background: #3b3e42;
  }
  .point-bar button {
    height: 30px;
    padding: 0 11px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: #ffffff;
    font-size: 13px;
    white-space: nowrap;
  }
  .point-bar button:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.16);
  }
  .point-bar button:disabled {
    opacity: 0.35;
  }
  .point-bar button[aria-pressed='true'] {
    background: #ffffff;
    color: #1b1d1f;
    font-weight: 600;
  }
  .point-bar .bin {
    display: inline-flex;
    align-items: center;
    padding: 0 8px;
  }
  output {
    align-self: center;
    min-width: 46px;
    text-align: center;
    font-variant-numeric: tabular-nums;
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
