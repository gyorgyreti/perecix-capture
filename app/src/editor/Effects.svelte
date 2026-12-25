<script lang="ts">
  // The effects of the whole picture, or of a picture put on it.
  import { t } from '../lib/ui.svelte';
  import type { Key } from '../lib/messages';
  import { BACKS, RATIOS, SIDES, type EdgeStyle } from './doc';
  import EdgeShape from './EdgeShape.svelte';
  import Section from './Section.svelte';
  import Shade from './Shade.svelte';
  import Slider from './Slider.svelte';
  import type { Editor } from './state.svelte';
  import Swatches from './Swatches.svelte';

  let { ed }: { ed: Editor } = $props();
  const fx = $derived(ed.fx), own = $derived(ed.shape?.k === 'img');
  const shaped = $derived(fx.edge.st !== 'straight' && SIDES.some((s) => fx.edge.sides[s]));
  let lastEdge: EdgeStyle = 'torn';
  const setEdge = (st: EdgeStyle) => {
    if (st !== 'straight') lastEdge = st;
    ed.setFx('edge', { st });
  };
  const bg = (i: number) => {
    const s = BACKS[i]?.[1] ?? ['#fff'];
    return s.length > 1 ? `linear-gradient(135deg, ${s.join(', ')})` : s[0];
  };
</script>

<div class="sections">
  <Section name={t('edge')} on={shaped} flip={(on) => ed.setFx('edge', on && !SIDES.some((s) => fx.edge.sides[s]) ? { st: lastEdge, sides: { ...fx.edge.sides, b: true } } : { st: on ? lastEdge : 'straight' })}>
    <EdgeShape st={fx.edge.st} z={fx.edge.z} sides={fx.edge.sides} set={setEdge} setZ={(z) => ed.setFx('edge', { z })} setSide={(s, on) => ed.setFx('edge', { sides: { ...fx.edge.sides, [s]: on } })} />
  </Section>
  <Section name={t('round')} on={fx.round.on} flip={(on) => ed.setFx('round', { on })}>
    <Slider name={t('radius')} value={fx.round.r} min={2} max={60} set={(r) => ed.setFx('round', { r })} />
    {#if shaped}<p class="muted small">{t('roundOff')}</p>{/if}
  </Section>
  <Section name={t('outline')} on={fx.line.on} flip={(on) => ed.setFx('line', { on })}>
    <Swatches value={fx.line.c} pick={(c) => ed.setFx('line', { c })} />
    <Slider name={t('width')} value={fx.line.w} min={1} max={24} set={(w) => ed.setFx('line', { w })} />
  </Section>
  <Section name={t('shadow')} on={fx.shadow.on} flip={(on) => ed.setFx('shadow', { on })}>
    <Shade value={fx.shadow} set={(change) => ed.setFx('shadow', change)} />
  </Section>
  {#if !own}
    <Section name={t('back')} on={fx.back.on} flip={(on) => ed.setFx('back', { on })}>
      <div class="backs">
        {#each BACKS as [key], i (key)}
          <button type="button" aria-label={t(key as Key)} title={t(key as Key)} aria-pressed={fx.back.bg === i} onclick={() => ed.setFx('back', { bg: i })}><span style="background: {bg(i)}"></span></button>
        {/each}
      </div>
      <Slider name={t('margin')} value={fx.back.pad} min={10} max={160} set={(pad) => ed.setFx('back', { pad })} />
      <div class="ratios">
        {#each RATIOS as [name], i (i)}<button type="button" class="choice" aria-pressed={fx.back.ratio === i} onclick={() => ed.setFx('back', { ratio: i })}>{name || t('free')}</button>{/each}
      </div>
    </Section>
    <Section name={t('device')} on={fx.device.on} flip={(on) => ed.setFx('device', { on })}>
      <div class="ratios">
        {#each ['laptop', 'phone'] as const as k (k)}<button type="button" class="choice" aria-pressed={fx.device.kind === k} onclick={() => ed.setFx('device', { kind: k })}>{t(k)}</button>{/each}
      </div>
    </Section>
  {/if}
</div>

<style>
  .sections {
    border-bottom: 1px solid var(--border);
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
  .backs {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .backs button {
    height: 30px;
    padding: 2px;
    border: 2px solid transparent;
    border-radius: 8px;
    background: none;
  }
  .backs button[aria-pressed='true'] {
    border-color: var(--accent-line);
  }
  .backs span {
    display: block;
    height: 100%;
    border-radius: 5px;
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.4);
  }
  .ratios {
    display: flex;
    gap: 5px;
  }
  .ratios .choice {
    flex: 1 1 auto;
    height: 32px;
    padding: 0 7px;
    font-size: 12.5px;
  }
</style>
