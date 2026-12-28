<script lang="ts">
  import { t } from '../lib/ui.svelte';
  import type { Key } from '../lib/messages';
  import { EASES, speed, allowedEase, type Ease } from './motion';

  let { value, eases, cover, pick }: {
    value: Ease; eases: Record<Ease, Key>; cover: boolean; pick: (e: Ease) => void;
  } = $props();
  const id = $props.id();
  let trigger: HTMLButtonElement, menu: HTMLDivElement;
  let open = $state(false);
  const options = $derived(EASES.filter(e => allowedEase(e, cover)));
  const samples = (e: Ease) => Array.from({ length: 91 }, (_, i) => speed[e](i / 90));
  const curve = (e: Ease) => e === 'jump' ? '1,17 27,17 27,3' :
    samples(e).map((v, i) => (1 + 26 * i / 90) + ',' + (17 - 14 * v)).join(' ');
  let animation: Animation | undefined;
  function stop() {
    animation?.cancel();
    animation = undefined;
  }
  function preview(row: HTMLElement, e: Ease) {
    stop();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const frames: Keyframe[] = samples(e).map((v, i) => ({
      transform: 'translateX(' + 64 * v + 'px)', offset: i / 120,
      easing: e === 'jump' ? 'steps(1, end)' : 'linear'
    }));
    frames.push({ transform: 'translateX(64px)', offset: 1 });
    animation = row.querySelector('i')!.animate(frames, { duration: 2000, iterations: Infinity });
  }
  function position() {
    if (!menu?.matches(':popover-open')) return;
    const r = trigger.getBoundingClientRect();
    const above = r.top > innerHeight - r.bottom;
    menu.style.maxHeight = Math.max(50, (above ? r.top : innerHeight - r.bottom) - 16) + 'px';
    menu.style.left = Math.max(6, Math.min(innerWidth - menu.offsetWidth - 6, r.left + (r.width - menu.offsetWidth) / 2)) + 'px';
    menu.style.top = (above ? r.top - menu.offsetHeight - 6 : r.bottom + 6) + 'px';
  }
  function dismiss() {
    menu.hidePopover();
    trigger.focus({ preventScroll: true });
  }
  function keys(event: KeyboardEvent) {
    event.stopPropagation();
    const rows = [...menu.querySelectorAll('button')];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next: Record<string, number> = {
      ArrowDown: (i + 1) % rows.length, ArrowUp: (i + rows.length - 1) % rows.length,
      Home: 0, End: rows.length - 1
    };
    if (event.key === 'Escape') dismiss();
    else if (event.key in next) rows[next[event.key]].focus();
    else return;
    event.preventDefault();
  }
</script>

<svelte:window onresize={position} />
{#snippet graph(e: Ease)}
  <svg width="28" height="20" aria-hidden="true"><polyline points={curve(e)} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /></svg>
{/snippet}
<button type="button" class="trigger" bind:this={trigger} popovertarget={id} aria-expanded={open}
  aria-label={t('wayNext') + ': ' + t(eases[value])} title={t('wayNext')}>
  {@render graph(value)} {t(eases[value])}
  <svg width="12" height="8" aria-hidden="true"><path d="M1 1L6 6L11 1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
</button>
<div bind:this={menu} {id} popover="auto" role="group" aria-label={t('wayNext')}
  ontoggle={() => {
    open = menu.matches(':popover-open');
    stop();
    if (open) {
      position();
      const current = menu.querySelector<HTMLButtonElement>('[aria-pressed=true]')!;
      current.scrollIntoView({ block: 'nearest' });
      if (trigger.matches(':focus-visible')) current.focus();
    }
  }}>
  {#each options as e (e)}
    <button type="button" aria-pressed={e === value} onkeydown={keys}
      onpointerenter={(event) => preview(event.currentTarget, e)} onpointerleave={stop}
      onfocus={(event) => { if (event.currentTarget.matches(':focus-visible')) preview(event.currentTarget, e); }}
      onblur={stop} onclick={() => { dismiss(); pick(e); }}>
      {@render graph(e)} {t(eases[e])}
      <span aria-hidden="true"><i></i></span>
      <b aria-hidden="true">{value === e ? '✓' : ''}</b>
    </button>
  {/each}
</div>

<style>
  button {
    display: flex; align-items: center; gap: 9px; color: white; font: inherit; font-size: 13px;
    background: transparent; padding: 0 10px; height: 34px; border: 0; border-radius: 6px; cursor: pointer;
  }
  .trigger { background: #3b3e42; height: 30px; min-width: 144px; }
  .trigger svg:last-child { margin-left: auto; }
  .trigger[aria-expanded=true] svg:last-child { transform: rotate(180deg); }
  div {
    position: fixed; inset: auto; padding: 5px; margin: 0; border: 1px solid #ffffff30;
    border-radius: 11px; background: #26282b; box-shadow: 0 5px 18px #0004; overflow: auto;
  }
  div button { width: 100%; min-width: 238px; }
  button[aria-pressed=true] { background: #34383e; }
  button:hover, button:focus-visible { background: #494e55; }
  button:focus-visible { outline: 1px solid #f7b13c; outline-offset: -1px; }
  svg:first-child, b { color: #f7b13c; }
  b { width: 13px; }
  span { margin-left: auto; width: 64px; height: 2px; background: #777e88; margin-right: 10px; }
  i { display: block; width: 8px; height: 8px; border-radius: 50%; background: #f7b13c; position: relative; top: -3px; left: -4px; }
</style>
