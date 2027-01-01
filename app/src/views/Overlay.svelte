<script lang="ts">
  // The frozen picture of one screen, over that screen. A click takes the window under the pointer, beside the windows the
  // whole screen; dragging takes an area.
  // Places are in the pixels of the picture; `k` pixels are one point of the page.
  import { emit, listen } from '@tauri-apps/api/event';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { onMount, tick } from 'svelte';
  import { api, type Begin, type Box, type Choice, type Kind } from '../lib/api';
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/ui.svelte';
  import { clamped, hit, inside, resized, spanned, type Grip } from './select';

  let { index }: { index: number } = $props();

  let b = $state.raw<Begin | null>(null), sel = $state.raw<Box | null>(null), at = $state.raw<[number, number] | null>(null);
  let choosing = $state(false), busy = $state(false), dragging = $state(false), moving = $state(false), here = $state(false), width = $state(1), height = $state(1);
  let frame = $state<HTMLCanvasElement>(), loupe = $state<HTMLCanvasElement>();
  let drag: { grip: Grip | 'new' | 'move'; from: [number, number]; box: Box; moved: boolean; had: boolean } | null = null;

  const k = $derived(b ? b.w / width : 1);
  /** `choosing`: the whole screen is asked for, and there are more of them. */
  const mode = $derived(choosing ? 'screen' : b?.kind ?? 'any');
  /** What would be taken now; it stays bright. */
  const shown = $derived.by((): { kind: Kind; rect: Box; window?: string; name?: string } | null => {
    if (!b) return null;
    if (sel) return { kind: 'area', rect: sel };
    const over = at && mode !== 'screen' && b.windows.find((w) => inside(w.rect, at!));
    if (over) return { kind: 'window', rect: clamped(over.rect, b.w, b.h), window: over.id, name: over.name };
    return here && mode !== 'window' ? { kind: 'screen', rect: whole(b) } : null;
  });
  const whole = (s: Begin): Box => ({ x: 0, y: 0, w: s.w, h: s.h });
  const css = (r: Box) => `left: ${r.x / k}px; top: ${r.y / k}px; width: ${r.w / k}px; height: ${r.h / k}px`;
  /** The name and the size are over it, or inside if there is no room. */
  const tag = (r: Box) => `left: ${Math.max(r.x / k, 6)}px; top: ${r.y / k > 34 ? r.y / k - 32 : r.y / k + 8}px`;
  const grips: Grip[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

  let starting = 0;
  async function begin(next: Begin) {
    const mine = ++starting, data = await api.frame(index).catch(() => null);
    if (!data || mine !== starting) return;
    b = next;
    sel = null;
    here = next.active;
    at = null;
    busy = dragging = choosing = false;
    drag = null;
    await tick();
    if (!frame) return;
    frame.width = next.w;
    frame.height = next.h;
    frame.getContext('2d', { alpha: false })!.putImageData(new ImageData(new Uint8ClampedArray(data), next.w, next.h), 0, 0);
    // Only now: the loupe shows the picture around it.
    at = next.pointer;
    await api.painted(index);
  }
  function end() {
    starting++;
    // The picture of a large screen is tens of megabytes: it is not kept.
    if (frame) frame.width = frame.height = 0;
    b = null;
  }

  onMount(() => {
    const offs = [
      listen<Begin>('begin', (e) => void begin(e.payload), { target: getCurrentWindow().label }),
      listen('end', end),
      // Something was done on another screen.
      listen<{ index: number; choosing: boolean }>('selecting', (e) => {
        if (e.payload.index === index) return;
        here = false;
        sel = at = null;
        choosing = e.payload.choosing;
      }),
    ];
    // It may have begun before this page was loaded.
    void Promise.all(offs).then(async () => {
      const now = await api.begin(index);
      if (now && !starting) await begin(now);
    });
    return () => offs.forEach((o) => void o.then((f) => f()));
  });

  function claim() {
    if (!here) void getCurrentWindow().setFocus();
    here = true;
    void emit('selecting', { index, choosing });
  }

  function finish(action: Choice['action'], what = shown) {
    if (!b || busy || !what) return;
    if (b.video) action = 'record';
    busy = true;
    void api.choose({ index, kind: what.kind, action, ...(what.kind === 'area' && { rect: what.rect }), ...(what.window && { window: what.window }) });
  }
  /** The whole screen, without a click on it: if there are more, the next click tells which. */
  function all() {
    if (!b || busy) return;
    if (b.screens < 2) return finish('done', { kind: 'screen', rect: whole(b) });
    sel = null;
    choosing = true;
    claim();
  }
  function again() {
    if (!b || busy) return;
    if (!b.last && !b.video) return void api.capture('again');
    if (!b.last) return;
    busy = true;
    void api.choose({ index, kind: 'area', rect: b.last, action: b.video ? 'record' : 'done' });
  }

  // ---- Pointer

  // The window gets its size when it is shown; the event about it may come later than the first click.
  const measure = () => ([width, height] = [innerWidth, innerHeight]);
  const point = (e: PointerEvent): [number, number] => [Math.min(Math.max(e.clientX * k, 0), b!.w), Math.min(Math.max(e.clientY * k, 0), b!.h)];

  function down(e: PointerEvent) {
    if (!b || busy || e.button !== 0) return;
    measure();
    at = point(e);
    if (!here) claim();
    const grip = sel && hit(sel, at, 9 * k);
    drag = { grip: grip ?? (sel && inside(sel, at) ? 'move' : 'new'), from: at, box: sel ?? { x: 0, y: 0, w: 0, h: 0 }, moved: false, had: !!sel };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (drag.grip === 'new') sel = null;
    dragging = true;
    moving = drag.grip === 'move';
  }
  function move(e: PointerEvent) {
    if (!b || busy) return;
    measure();
    at = point(e);
    if (!here && !e.buttons) claim();
    if (!drag || mode !== 'any') return;
    const [dx, dy] = [at[0] - drag.from[0], at[1] - drag.from[1]];
    // A hand that clicks may move a little.
    drag.moved ||= Math.hypot(dx, dy) >= 4 * k;
    if (drag.grip === 'new' && !drag.moved) return;
    if (drag.grip === 'new') sel = spanned(drag.from, at, e.shiftKey);
    else if (drag.grip === 'move') sel = clamped({ ...drag.box, x: Math.round(drag.box.x + dx), y: Math.round(drag.box.y + dy) }, b.w, b.h, true);
    else sel = clamped(resized(drag.box, drag.grip, dx, dy), b.w, b.h);
  }
  function up() {
    const d = drag;
    drag = null;
    dragging = false;
    if (!d) return;
    // A click takes what is under it; if there was a selection, a click beside it only lets that go.
    if (d.grip === 'new' && !d.moved) return d.had ? undefined : finish('done');
    if (sel && (sel.w < 3 * k || sel.h < 3 * k)) sel = null;
    if (sel && d.grip === 'new' && b?.quick) finish('done');
  }

  const cursor = $derived.by(() => {
    if (mode !== 'any') return 'pointer';
    const g = sel && at && !dragging && hit(sel, at, 9 * k);
    if (g) return `${g}-resize`;
    return sel && at && !dragging && inside(sel, at) ? 'move' : dragging ? '' : 'crosshair';
  });

  function keydown(e: KeyboardEvent) {
    if (!b) return;
    const cmd = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    const step = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, [number, number]>)[key];
    if (key === 'escape') void api.cancel();
    else if (key === 'enter' && !(e.target as HTMLElement).closest('button')) finish('done');
    else if (cmd && key === 'c') finish('copy');
    else if (key === 'e' && !cmd) finish('edit');
    else if (key === 'f' && !cmd && mode !== 'window') all();
    else if (step && sel) {
      // With Alt the lower right corner moves, otherwise the whole selection.
      const n = e.shiftKey ? 10 : 1, [dx, dy] = [step[0] * n, step[1] * n];
      sel = e.altKey ? clamped(resized(sel, 'se', dx, dy), b.w, b.h) : clamped({ ...sel, x: sel.x + dx, y: sel.y + dy }, b.w, b.h, true);
    } else return;
    e.preventDefault();
  }

  // ---- The loupe: 15 by 11 pixels, ten times larger

  const CELLS = [15, 11], CELL = 10;
  const showLoupe = $derived(!!b && mode === 'any' && here && !!at && !busy && (dragging ? !moving : !sel));
  $effect(() => {
    if (!showLoupe || !loupe || !frame || !at) return;
    const c = loupe.getContext('2d')!, [w, h] = CELLS, x = Math.floor(at[0]) - (w >> 1), y = Math.floor(at[1]) - (h >> 1);
    c.fillStyle = '#141414';
    c.fillRect(0, 0, w * CELL, h * CELL);
    c.imageSmoothingEnabled = false;
    c.drawImage(frame, x, y, w, h, 0, 0, w * CELL, h * CELL);
    c.strokeStyle = 'rgba(31, 169, 113, 0.55)';
    c.lineWidth = CELL;
    c.beginPath();
    const mx = ((w >> 1) + 0.5) * CELL, my = ((h >> 1) + 0.5) * CELL;
    c.moveTo(mx, 0); c.lineTo(mx, my - CELL); c.moveTo(mx, my + CELL); c.lineTo(mx, h * CELL);
    c.moveTo(0, my); c.lineTo(mx - CELL, my); c.moveTo(mx + CELL, my); c.lineTo(w * CELL, my);
    c.stroke();
    // The pixel under the pointer, seen on any colour.
    c.lineWidth = 1;
    c.strokeStyle = '#141414';
    c.strokeRect(mx - CELL / 2 - 0.5, my - CELL / 2 - 0.5, CELL + 1, CELL + 1);
    c.strokeStyle = '#ffffff';
    c.strokeRect(mx - CELL / 2 - 1.5, my - CELL / 2 - 1.5, CELL + 3, CELL + 3);
  });
  const loupeAt = $derived.by(() => {
    if (!at) return '';
    const [x, y] = [at[0] / k, at[1] / k], [w, h] = [CELLS[0] * CELL + 4, CELLS[1] * CELL + 28];
    return `left: ${x + 22 + w > width ? x - 22 - w : x + 22}px; top: ${y + 22 + h > height ? y - 22 - h : y + 22}px`;
  });

  // The buttons are under the selection; if there is no room, then over it, else inside.
  const buttons = $derived.by(() => {
    if (!sel) return '';
    const y = (sel.y + sel.h) / k, top = sel.y / k, r = Math.min(Math.max((sel.x + sel.w) / k, 330), width);
    return `right: ${width - r}px; top: ${y + 60 < height ? y + 10 : top > 90 ? top - 58 : y - 58}px`;
  });
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} onkeydown={keydown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={['all', !b && 'none']} style="cursor: {cursor}" onpointerdown={down} onpointermove={move} onpointerup={up} ondblclick={() => sel && finish('done')}
  onpointerleave={() => !dragging && (at = null)} oncontextmenu={() => api.cancel()}
>
  <canvas class="frame" bind:this={frame}></canvas>
  {#if shown}
    <div class={['hole', shown.kind]} style={css(shown.rect)}>
      {#if shown.kind === 'area' && !busy}{#each grips as g (g)}<i class={g}></i>{/each}{/if}
    </div>
    <span class="size" style={tag(shown.rect)}>{#if shown.kind !== 'area'}<b>{shown.name ?? t('screen')}</b>{/if}{Math.round(shown.rect.w)} × {Math.round(shown.rect.h)}</span>
  {:else}
    <div class="shade"></div>
  {/if}
  {#if showLoupe}
    <div class="loupe" style={loupeAt}>
      <canvas bind:this={loupe} width={CELLS[0] * CELL} height={CELLS[1] * CELL}></canvas>
      <span>{at ? `${Math.floor(at[0])}, ${Math.floor(at[1])}` : ''}</span>
    </div>
  {/if}
  {#if b && here && !busy}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="over" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()} ondblclick={(e) => e.stopPropagation()}>
      {#if sel && !dragging}
        <div class="card buttons" style={buttons}>
          <button type="button" class="icon-btn big" aria-label={t('cancel')} title={t('cancel')} onclick={() => api.cancel()}><Icon name="x" /></button>
          {#if b.video}
            <button type="button" class="btn primary" onclick={() => finish('record')}><Icon name="next" />{t('next')}</button>
          {:else}
            <button type="button" class="btn" onclick={() => finish('copy')}><Icon name="copy" />{t('copy')}</button>
            <button type="button" class="btn" onclick={() => finish('edit')}><Icon name="edit" />{t('edit')}</button>
            <button type="button" class="btn primary" onclick={() => finish('done')}><Icon name="check" />{t('done')}</button>
          {/if}
        </div>
      {/if}
      {#if b.bar && !dragging && !choosing}
        <div class="card bar" role="toolbar" aria-label={t(b.video ? 'recordVideo' : 'whatToCapture')}>
          {#if b.video}<span class="what"><i></i>{t('video')}</span><hr />{/if}
          <button type="button" title="{t('screen')} (F)" onclick={all}><Icon name="screen" size={18} />{t('screen')}</button>
          <button type="button" disabled={b.video ? !b.last : !b.again} title={(b.video ? b.last : b.again) ? '' : t('noAgain')} onclick={again}><Icon name="again" size={18} />{t('again')}</button>
          <hr />
          {#if !b.video}
            <button type="button" onclick={() => api.capture('bar', b!.delay)}><Icon name="clock" size={18} />{t('inSeconds', { n: b.delay })}</button>
            <button type="button" onclick={() => api.capture('video')}><Icon name="video" size={18} />{t('video')}</button>
            <hr />
          {/if}
          <button type="button" aria-label={t('cancel')} title="{t('cancel')} (Esc)" onclick={() => api.cancel()}><Icon name="x" size={18} /></button>
        </div>
      {/if}
      {#if !sel && !dragging}
        <p class={['help', b.bar && !choosing && 'above']}>{t(`${mode}Help`)}</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .all {
    position: fixed;
    inset: 0;
    overflow: hidden;
    touch-action: none;
  }
  .none {
    visibility: hidden;
  }
  .frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .shade {
    position: absolute;
    inset: 0;
    background: rgba(14, 18, 16, 0.42);
  }
  .hole {
    position: absolute;
    box-shadow: 0 0 0 9999px rgba(14, 18, 16, 0.55);
    outline: 2px solid #1fa971;
  }
  .hole.screen {
    outline-offset: -5px;
    outline-width: 5px;
  }
  .what {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 0 8px 0 12px;
    font-weight: 600;
  }
  .what i {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #d43d2a;
  }
  .hole i {
    position: absolute;
    width: 11px;
    height: 11px;
    margin: -5.5px;
    border: 2px solid #1fa971;
    border-radius: 50%;
    background: #ffffff;
  }
  .nw, .n, .ne { top: 0; }
  .sw, .s, .se { top: 100%; }
  .e, .w { top: 50%; }
  .nw, .w, .sw { left: 0; }
  .ne, .e, .se { left: 100%; }
  .n, .s { left: 50%; }
  .size,
  .loupe span,
  .help {
    background: #141414;
    color: #ffffff;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .size {
    position: absolute;
    max-width: 60vw;
    padding: 3px 9px;
    overflow: hidden;
    border-radius: 6px;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }
  .size b {
    margin-right: 10px;
    font-weight: 600;
  }
  .loupe {
    position: absolute;
    border: 2px solid #ffffff;
    border-radius: 10px;
    overflow: hidden;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
    pointer-events: none;
  }
  .loupe canvas,
  .loupe span {
    display: block;
  }
  .loupe span {
    padding: 2px 0 3px;
    text-align: center;
  }
  .over {
    cursor: default;
  }
  .card {
    position: absolute;
    display: flex;
    gap: 6px;
    padding: 6px;
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .big {
    width: 36px;
    height: 36px;
  }
  .bar {
    left: 50%;
    bottom: 40px;
    gap: 3px;
    align-items: center;
    border-radius: 14px;
    transform: translateX(-50%);
  }
  .bar button {
    height: 44px;
    padding: 0 14px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
  }
  .bar button:hover:enabled {
    background: var(--surface-2);
  }
  .bar button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  hr {
    width: 1px;
    height: 26px;
    margin: 0 4px;
    border: 0;
    background: var(--border-strong);
  }
  .help {
    position: absolute;
    left: 50%;
    bottom: 44px;
    margin: 0;
    padding: 8px 16px;
    border-radius: 10px;
    transform: translateX(-50%);
    white-space: nowrap;
    pointer-events: none;
  }
  .above {
    bottom: 108px;
  }
</style>
