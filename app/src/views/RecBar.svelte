<script lang="ts">
  // The bar of a video: first what should be heard and shown, then the time, pause and the end.
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import { api, type AppSettings, type Recording } from '../lib/api';
  import { app, set } from '../lib/info.svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { clock } from '../lib/time';
  import { t } from '../lib/ui.svelte';

  type Wish = keyof AppSettings['video'];
  /** Under this the microphone gives nothing at all, not even the noise of the room. */
  const SILENT = 1 / 255;
  const BARS = 8;

  let v = $state.raw<Recording | null>(null), box = $state<HTMLElement>(), asking = $state(false);
  let seconds = $state(0), paused = $state(false), levels = $state<number[]>(Array(BARS).fill(0)), silent = $state(false);
  let quiet = 0;

  const wish = $derived(app.info.settings.video);
  const wishes: [Wish, IconName, Key][] = [['microphone', 'mic', 'microphone'], ['sound', 'sound', 'computerSound'], ['clicks', 'click', 'clicks'], ['count', 'clock', 'countdown']];
  const on = (w: Wish) => wish[w] && !(w === 'microphone' && (v?.microphone === 'none' || v?.microphone === 'denied'));
  const missing = (w: Wish) => w === 'microphone' && v?.microphone === 'none';
  const hears = $derived(wish.microphone && v?.microphone === 'ready');
  const problem = $derived.by((): Key | null => {
    if (v?.stage === 'live') return silent ? 'micSilent' : null;
    return v?.stage === 'setup' && wish.microphone && v.microphone === 'denied' ? 'micDenied' : null;
  });

  onMount(() => {
    const off = listen<Recording>('video', (e) => e.payload.stage && (v = e.payload));
    void api.video().then((now) => (v = now));
    const timer = setInterval(async () => {
      if (v?.stage !== 'live') return;
      const l = await api.videoLevel();
      seconds = l.seconds;
      paused = l.paused;
      levels = [...levels.slice(1), l.level];
      if (!paused) quiet = l.level > SILENT ? 0 : quiet + 1;
      silent = hears && quiet > 40;
    }, 100);
    return () => {
      clearInterval(timer);
      void off.then((f) => f());
    };
  });

  let shown = false;
  $effect(() => {
    if (!box) return;
    const o = new ResizeObserver(async () => {
      // With room for its shadow.
      await api.videoFit(box!.offsetWidth + 28, box!.offsetHeight + 28);
      if (!shown) await api.ready();
      shown = true;
    });
    o.observe(box);
    return () => o.disconnect();
  });

  async function toggle(w: Wish) {
    if (w === 'microphone' && !on(w)) {
      // The Mac asks the user now, not when the recording starts.
      if (!(await api.videoMicrophone())) await set({ video: { ...wish, microphone: v?.microphone === 'denied' } });
      v = await api.video();
      return;
    }
    await set({ video: { ...wish, [w]: !wish[w] } });
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') asking ? (asking = false) : v?.stage === 'count' ? void api.cancel() : void api.videoCancel();
    if (e.key === 'Enter' && v?.stage === 'setup' && !(e.target as HTMLElement).closest('button')) void api.videoBegin();
  }
</script>

<svelte:window onkeydown={keydown} />

{#if v?.stage}
  <section bind:this={box} aria-label={t(v.stage === 'live' ? 'recordVideo' : 'setupVideo')} data-tauri-drag-region>
    {#if problem}<button type="button" class="problem" disabled={v.stage === 'live'} onclick={() => api.videoMicrophone()}><Icon name="warn" />{t(problem)}</button>{/if}
    <div class="row" data-tauri-drag-region>
      {#if v.stage === 'setup'}
        {#each wishes as [id, icon, name] (id)}
          <button type="button" class="wish" aria-pressed={on(id)} disabled={missing(id)} title={missing(id) ? t('noMic') : ''} onclick={() => toggle(id)}><Icon name={icon} size={18} />{t(name)}</button>
        {/each}
        <button type="button" class="btn primary go" onclick={() => api.videoBegin()}><i></i>{t('startRecording')}</button>
        <button type="button" class="icon-btn" aria-label={t('cancel')} title="{t('cancel')} (Esc)" onclick={() => api.videoCancel()}><Icon name="x" size={18} /></button>
      {:else if v.stage === 'count'}
        <span class="word" data-tauri-drag-region>{t('soon')}</span>
        <button type="button" class="btn" onclick={() => api.cancel()}>{t('cancel')}</button>
      {:else if v.stage === 'busy'}
        <span class="word" data-tauri-drag-region>{t('moment')}</span>
      {:else if asking}
        <span class="word" data-tauri-drag-region>{t('askDiscard')}</span>
        <button type="button" class="btn" onclick={() => (asking = false)}>{t('cancel')}</button>
        <button type="button" class="btn danger" onclick={() => api.videoDiscard()}><Icon name="trash" />{t('discard')}</button>
      {:else}
        <i class={['dot', paused && 'still']}></i>
        <span class="time" role="timer" data-tauri-drag-region><b>{clock(seconds)}</b> <span class="muted">{t(paused ? 'paused' : 'recording')}</span></span>
        {#if hears}
          <hr />
          <span class="level" role="img" aria-label={t('micLevel')}><Icon name="mic" size={18} />{#each levels as l, n (n)}<i style="height: {4 + Math.min(1, Math.sqrt(paused ? 0 : l) * 1.3) * 20}px"></i>{/each}</span>
        {/if}
        <hr />
        <button type="button" class="btn pause" onclick={() => api.videoPause(!paused)}><Icon name={paused ? 'play' : 'pause'} />{t(paused ? 'goOn' : 'pause')}</button>
        <button type="button" class="btn primary" onclick={() => api.videoFinish()}><Icon name="stop" />{t('done')}</button>
        <button type="button" class="icon-btn" aria-label={t('discard')} title={t('discard')} onclick={() => (asking = true)}><Icon name="trash" size={18} /></button>
      {/if}
    </div>
  </section>
{/if}

<style>
  section {
    position: fixed;
    left: 14px;
    bottom: 14px;
    width: max-content;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface);
    box-shadow: 0 4px 12px rgba(20, 20, 20, 0.28);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    white-space: nowrap;
  }
  .btn,
  .wish {
    height: 40px;
  }
  .wish {
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: 9px;
    background: var(--surface);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .wish:hover:enabled {
    background: var(--surface-2);
  }
  .wish:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .wish[aria-pressed='true'] {
    border-color: var(--accent-line);
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .icon-btn {
    width: 40px;
    height: 40px;
  }
  .go {
    margin-left: 4px;
    padding: 0 16px;
    gap: 9px;
  }
  .go i,
  .dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #ff6b57;
  }
  .dot {
    margin-left: 8px;
    background: #d43d2a;
  }
  .still {
    background: #8b9096;
  }
  .time {
    min-width: 124px;
    cursor: default;
  }
  .time b {
    font-size: 18px;
    font-variant-numeric: tabular-nums;
  }
  .word {
    padding: 0 12px;
    cursor: default;
  }
  .level {
    display: flex;
    align-items: center;
    gap: 3px;
    height: 24px;
    color: var(--muted);
  }
  .level i {
    width: 4px;
    border-radius: 2px;
    background: var(--accent-line);
  }
  .level i:first-of-type {
    margin-left: 5px;
  }
  hr {
    width: 1px;
    height: 26px;
    margin: 0 4px;
    border: 0;
    background: var(--border-strong);
  }
  .pause {
    min-width: 104px;
  }
  .problem {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px 4px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--danger);
    font-size: 13px;
  }
  .problem:disabled {
    cursor: default;
  }
</style>
