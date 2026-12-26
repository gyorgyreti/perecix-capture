<script lang="ts">
  // What opens from the tab: every kind of capture, with its hotkey.
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import { api, type Action, type Recording } from '../lib/api';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import { app, keyLabel } from '../lib/info.svelte';
  import Logo from '../lib/Logo.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';

  const kinds: [Action, IconName, Key][] = [
    ['area', 'area', 'area'], ['window', 'window', 'window'], ['screen', 'screen', 'screen'], ['again', 'again', 'again'], ['video', 'video', 'recordVideo'], ['bar', 'dots', 'allInOne'], ['clipboard', 'clipboard', 'openClipboard'],
  ];
  let card = $state<HTMLElement>();
  // The system puts the focus on the first button when the panel opens: a frame there would only be in the way.
  let keys = false, filming = $state(false);

  onMount(() => {
    const o = new ResizeObserver(() => void api.tabHeight(card!.offsetHeight));
    o.observe(card!);
    const off = listen<Recording>('video', (e) => (filming = !!e.payload.stage));
    void api.video().then((v) => (filming = !!v.stage));
    return () => {
      o.disconnect();
      void off.then((f) => f());
    };
  });
  function open() {
    void api.tabClose();
    void api.openView('library');
  }
</script>

<svelte:window
  onkeydown={(e) => {
    keys = true;
    if (e.key === 'Escape') void api.tabClose();
  }}
  onblur={() => (keys = false)}
/>

<section bind:this={card} onfocusin={(e) => keys || (e.target as HTMLElement).blur()} aria-label="Perecix Capture">
  <header>
    <Logo size={15} />
    <button type="button" class="icon-btn" title={t('openMain')} aria-label={t('openMain')} onclick={open}><Icon name="edit" /></button>
  </header>
  <div class="list">
    {#each kinds as [id, icon, name] (id)}
      <button type="button" onclick={() => api.tabCapture(id)}><Icon name={id === 'video' && filming ? 'stop' : icon} size={18} /><span>{t(id === 'video' && filming ? 'stopVideo' : name)}</span>{#if app.info.settings.hotkeys[id] && !app.info.taken.includes(id)}<kbd>{keyLabel(app.info.settings.hotkeys[id])}</kbd>{/if}</button>
    {/each}
  </div>
</section>

<style>
  section {
    margin: 10px;
    border: 1px solid var(--border-strong);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: 0 4px 14px rgba(20, 20, 20, 0.22);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 8px 16px;
  }
  .list {
    padding: 0 6px 6px;
  }
  .list button {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    height: 40px;
    padding: 0 10px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    text-align: left;
  }
  .list button:hover {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .list span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  kbd {
    color: var(--muted);
    font: inherit;
    font-size: 12.5px;
  }
</style>
