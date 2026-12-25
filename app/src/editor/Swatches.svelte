<script lang="ts">
  import { t } from '../lib/ui.svelte';
  import { COLOR_KEYS, COLORS } from './doc';
  let { value, pick }: { value: string; pick: (c: string) => void } = $props();
  /** An empty value is none of the colours: transparent. */
  const own = $derived(!!value && !COLORS.some((c) => c.toLowerCase() === value.toLowerCase()));
</script>

<div class="row">
  {#each COLORS as c, i (c)}
    <button type="button" aria-label={t(COLOR_KEYS[i])} title={t(COLOR_KEYS[i])} aria-pressed={c.toLowerCase() === value.toLowerCase()} onclick={() => pick(c)}><span style="background: {c}"></span></button>
  {/each}
  <label class={{ on: own }} title={t('otherColor')}>
    <span style="background: {own ? value : 'conic-gradient(#d43d2a, #f5b301, #1fa971, #2563eb, #9b4dca, #d43d2a)'}"></span>
    <input type="color" aria-label={t('otherColor')} value={value || '#ffffff'} oninput={(e) => pick(e.currentTarget.value)} />
  </label>
</div>

<style>
  .row {
    display: flex;
    gap: 1px;
  }
  button,
  label {
    position: relative;
    width: 28px;
    height: 28px;
    padding: 3px;
    border: 2px solid transparent;
    border-radius: 50%;
    background: none;
    cursor: pointer;
  }
  button[aria-pressed='true'],
  label.on {
    border-color: var(--accent-line);
  }
  span {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.45);
  }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
</style>
