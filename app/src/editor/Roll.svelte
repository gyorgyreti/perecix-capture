<script lang="ts">
  // A column that can be scrolled. Where there is more of it, it fades out and a small arrow shows the way; the scroll bar
  // of a Mac is hidden until somebody scrolls, so it would not tell.
  import type { Snippet } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/ui.svelte';
  let { children }: { children: Snippet } = $props();
  let view = $state<HTMLDivElement>(), up = $state(false), down = $state(false);

  function look() {
    if (!view) return;
    up = view.scrollTop > 2;
    down = view.scrollTop + view.clientHeight < view.scrollHeight - 2;
  }
  $effect(() => {
    if (!view) return;
    const o = new ResizeObserver(look);
    o.observe(view);
    for (const c of view.children) o.observe(c);
    return () => o.disconnect();
  });
  const go = (dir: 1 | -1) => view?.scrollBy({ top: dir * view.clientHeight * 0.7, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
</script>

<div class="roll">
  <div class="view" bind:this={view} onscroll={look}>{@render children()}</div>
  {#if up}<div class="more top"><button type="button" tabindex="-1" aria-label={t('moreAbove')} title={t('moreAbove')} onclick={() => go(-1)}><Icon name="up" size={14} /></button></div>{/if}
  {#if down}<div class="more"><button type="button" tabindex="-1" aria-label={t('moreBelow')} title={t('moreBelow')} onclick={() => go(1)}><Icon name="down" size={14} /></button></div>{/if}
</div>

<style>
  .roll {
    position: relative;
    flex: none;
    min-height: 0;
    background: var(--surface);
  }
  .view {
    height: 100%;
    overflow-y: auto;
    scrollbar-width: none;
  }
  .view::-webkit-scrollbar {
    display: none;
  }
  .more {
    position: absolute;
    left: 0;
    right: 1px;
    bottom: 0;
    height: 54px;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 6px;
    background: linear-gradient(transparent, var(--surface) 75%);
    pointer-events: none;
  }
  .top {
    top: 0;
    bottom: auto;
    align-items: flex-start;
    padding: 6px 0 0;
    background: linear-gradient(var(--surface) 25%, transparent);
  }
  button {
    width: 44px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 12px;
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 6px rgba(20, 20, 20, 0.14);
    pointer-events: auto;
  }
  button:hover {
    background: var(--surface-2);
  }
</style>
