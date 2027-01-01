<script lang="ts">
  // One shortcut: a click, then the new combination.
  import { api } from '../lib/api';
  import { keyLabel } from '../lib/info.svelte';
  import { t } from '../lib/ui.svelte';
  import { comboOf } from './combo';

  let { label, value, taken, change }: { label: string; value: string; taken: boolean; change: (combo: string) => Promise<void> } = $props();
  let on = $state(false), problem = $state('');

  function start() {
    on = true;
    problem = '';
    void api.pauseHotkeys(true);
  }
  function stop() {
    if (!on) return;
    on = false;
    void api.pauseHotkeys(false);
  }
  async function keydown(e: KeyboardEvent) {
    if (!on || e.key === 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return stop();
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      await change('');
      return stop();
    }
    const combo = comboOf(e);
    if (!combo) return;
    if (!(await api.hotkeyOk(combo))) return void (problem = t('needModifier'));
    await change(combo);
    stop();
  }
  // Windows gives a page only the release of Print Screen, never the press.
  const keyup = (e: KeyboardEvent) => e.code === 'PrintScreen' && keydown(e);
</script>

<span class="hotkey">
  <button type="button" class={{ on }} aria-label="{label}: {value ? keyLabel(value) : t('off')}" onclick={() => (on ? stop() : start())} onkeydown={keydown} onkeyup={keyup} onblur={stop}>
    {on ? t('pressKeys') : value ? keyLabel(value) : t('off')}
  </button>
  {#if problem || (taken && value)}<span class="error" role="alert">{problem || t('taken')}</span>{/if}
</span>

<style>
  .hotkey {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
  }
  button {
    min-width: 132px;
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    background: var(--surface-2);
    font-size: 13px;
  }
  .on {
    border-color: var(--accent-line);
    background: var(--accent-softer);
  }
</style>
