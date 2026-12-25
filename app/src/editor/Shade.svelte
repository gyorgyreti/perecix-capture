<script lang="ts">
  // The settings of a shadow: of the whole picture, of a picture put on it, or of a text.
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import type { Shadow } from './doc';
  import Slider from './Slider.svelte';
  import Swatches from './Swatches.svelte';
  let { value, set }: { value: Shadow; set: (change: Partial<Shadow>) => void } = $props();
  const dirs = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [x, y] as [number, number]));
  const dirName = ([x, y]: [number, number]) => [['top', '', 'bottom'][y], ['left', '', 'right'][x]].filter(Boolean).map((k) => t(k as Key)).join(', ') || t('center');
</script>

<div class="fall">
  <div class="dirs" role="group" aria-label={t('lightTo')}>
    {#each dirs as d (d.join())}
      <button type="button" class="choice" aria-label={dirName(d)} title={dirName(d)} aria-pressed={value.dir[0] === d[0] && value.dir[1] === d[1]} onclick={() => set({ dir: d })}><span></span></button>
    {/each}
  </div>
  <span class="muted">{t('lightTo')}</span>
</div>
<Slider name={t('distance')} value={value.dist} min={0} max={40} set={(dist) => set({ dist })} />
<Slider name={t('softness')} value={value.blur} min={0} max={40} set={(blur) => set({ blur })} />
<Slider name={t('strength')} value={value.op} min={10} max={90} set={(op) => set({ op })} />
<Swatches value={value.c} pick={(c) => set({ c })} />

<style>
  .muted {
    font-size: 12.5px;
  }
  .fall {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .dirs {
    display: grid;
    grid-template-columns: repeat(3, 26px);
    gap: 3px;
    flex: none;
  }
  .dirs .choice {
    height: 22px;
    padding: 0;
    border-radius: 6px;
  }
  .dirs span {
    width: 7px;
    height: 7px;
    border-radius: 4px;
    background: var(--border-strong);
  }
  .dirs [aria-pressed='true'] span {
    background: var(--accent-line);
  }
</style>
