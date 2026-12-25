<script lang="ts">
  // The font of a text: every one is shown in its own letters.
  import { tick } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/ui.svelte';
  import type { Editor } from './state.svelte';
  import { familyOf } from './text';
  let { ed }: { ed: Editor } = $props();
  let open = $state(false), search = $state(''), field = $state<HTMLInputElement>(), list = $state<HTMLDivElement>(), head = $state<HTMLButtonElement>();
  const now = $derived(ed.look.font), found = $derived((ed.fonts ?? []).filter((n) => n.toLowerCase().includes(search.trim().toLowerCase())));

  async function flip() {
    open = !open;
    if (!open) return;
    search = '';
    await ed.findFonts();
    await tick();
    field?.focus({ preventScroll: true });
    list?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }
  function keydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    open = false;
    head?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div onkeydown={open ? keydown : undefined}>
  <button type="button" class="choice head" bind:this={head} aria-expanded={open} onclick={flip}><span style="font-family: {familyOf(now)}">{now ?? t('systemFont')}</span><Icon name={open ? 'up' : 'down'} size={14} /></button>
  {#if open}
    <div class="box">
      <input class="input" type="search" bind:this={field} bind:value={search} placeholder={t('findFont')} aria-label={t('findFont')} />
      <div class="list" bind:this={list}>
        {#if !search}<button type="button" aria-pressed={!now} onclick={() => ed.setLook({ font: undefined })}>{t('systemFont')}</button>{/if}
        {#each found as n (n)}<button type="button" aria-pressed={now === n} title={n} style="font-family: {familyOf(n)}" onclick={() => ed.setLook({ font: n })}>{n}</button>{/each}
        {#if search && !found.length}<p class="muted">{t('noMatch')}</p>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .head {
    width: 100%;
    justify-content: space-between;
    padding: 0 10px 0 12px;
    font-size: 14px;
  }
  .head span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .box {
    margin-top: 6px;
    border: 1px solid var(--border-strong);
    border-radius: 9px;
    overflow: hidden;
  }
  .input {
    width: 100%;
    height: 34px;
    border: 0;
    border-bottom: 1px solid var(--border);
    border-radius: 0;
    font-size: 13px;
    outline: none;
  }
  .box:focus-within {
    border-color: var(--accent);
  }
  .list {
    height: 210px;
    padding: 4px;
    overflow-y: auto;
  }
  .list button {
    display: block;
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 15px;
    line-height: 30px;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    /* Hundreds of fonts: only those are read that are seen. */
    content-visibility: auto;
    contain-intrinsic-height: 30px;
  }
  .list button:hover {
    background: var(--surface-2);
  }
  .list [aria-pressed='true'] {
    background: var(--accent-softer);
    color: var(--accent-ink);
  }
  p {
    margin: 8px;
    font-size: 13px;
  }
</style>
