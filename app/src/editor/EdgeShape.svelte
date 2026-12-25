<script lang="ts">
  import { t } from '../lib/ui.svelte';
  import { SIDES, type EdgeStyle, type Side } from './doc';
  import { outline } from './paper';
  import Slider from './Slider.svelte';

  let { st, z, sides = null, fade = true, set, setZ, setSide }: {
    st: EdgeStyle; z: number; sides?: Record<Side, boolean> | null; fade?: boolean;
    set: (s: EdgeStyle) => void; setZ: (z: number) => void; setSide?: (s: Side, on: boolean) => void;
  } = $props();

  const all: EdgeStyle[] = ['straight', 'torn', 'wave', 'saw', 'fade'];
  const names = { t: 'top', r: 'right', b: 'bottom', l: 'left' } as const;
  const line = (s: EdgeStyle) => {
    const p = outline(76, 20, s === 'straight' ? {} : { b: { st: s, z: s === 'torn' ? 9 : 6, seed: 5, at: 0 } }, undefined, 0.5);
    return `M${p.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}z`;
  };
</script>

<div>
  <h3 class="label">{t('edgeShape')}</h3>
  <div class="styles">
    {#each all.filter((s) => fade || s !== 'fade') as s (s)}
      <button type="button" class="choice" aria-pressed={st === s} onclick={() => set(s)}>
        <svg width="76" height="20" aria-hidden="true">
          {#if s === 'fade'}<defs><linearGradient id="fade" x2="0" y2="1"><stop offset=".2" stop-color="currentColor" /><stop offset="1" stop-color="currentColor" stop-opacity="0" /></linearGradient></defs>{/if}
          <path d={line(s)} fill={s === 'fade' ? 'url(#fade)' : 'currentColor'} />
        </svg>
        {t(s)}
      </button>
    {/each}
  </div>
</div>
{#if sides && st !== 'straight'}
  <div>
    <h3 class="label">{t('whichSide')}</h3>
    <div class="sides">
      {#each SIDES as s (s)}
        <button type="button" class="choice" aria-label={t(names[s])} title={t(names[s])} aria-pressed={sides[s]} onclick={() => setSide?.(s, !sides![s])}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
            <rect x="3" y="3" width="14" height="14" opacity=".35" />
            <path stroke-width="3" d={{ t: 'M3 3h14', r: 'M17 3v14', b: 'M3 17h14', l: 'M3 3v14' }[s]} />
          </svg>
        </button>
      {/each}
    </div>
  </div>
{/if}
{#if st !== 'straight'}<Slider name={t('depth')} value={z} min={4} max={28} set={setZ} />{/if}

<style>
  .styles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .styles .choice {
    height: 54px;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
  }
  .styles svg {
    color: var(--accent-line);
    opacity: 0.75;
  }
  .sides {
    display: flex;
    gap: 6px;
  }
  .sides .choice {
    flex: 1;
    padding: 0;
    height: 38px;
  }
</style>
