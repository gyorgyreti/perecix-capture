<script lang="ts">
  // The effects of the whole picture, or of a picture put on it.
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/ui.svelte';
  import type { Key } from '../lib/messages';
  import { BACKS, RATIOS, SIDES, STYLES, type EdgeStyle, type Fx } from './doc';
  import EdgeShape from './EdgeShape.svelte';
  import Section from './Section.svelte';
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
  /** The small picture of a style, drawn with CSS. */
  const look = (f: Fx) => {
    const s: string[] = [];
    if (f.round.on) s.push('border-radius: 4px');
    if (f.line.on) s.push(`outline: ${f.line.w > 10 ? 3 : 1.5}px solid ${f.line.c}`);
    if (f.shadow.on) s.push('box-shadow: 0 3px 5px rgba(20,20,20,.5)');
    if (f.edge.st !== 'straight' && f.edge.st !== 'fade') s.push('clip-path: polygon(0 0, 100% 0, 94% 20%, 100% 45%, 93% 70%, 97% 92%, 80% 100%, 62% 90%, 45% 100%, 25% 91%, 10% 100%, 0 93%)');
    return s.join(';');
  };
  const dirs = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [x, y] as [number, number]));
  const dirName = ([x, y]: [number, number]) => [['top', '', 'bottom'][y], ['left', '', 'right'][x]].filter(Boolean).map((k) => t(k as Key)).join(', ') || t('center');
</script>

{#snippet preset(name: string, title: string, f: Fx, drop = false)}
  <div class="preset">
    <button type="button" class="choice" aria-pressed={!own && ed.doc?.style === name} onclick={() => ed.setStyle(name, structuredClone(f))}>
      <span class="paper" style="background: {f.back.on ? bg(f.back.bg) : 'var(--stage)'}"><span style={look(f)}></span></span>{title}
    </button>
    {#if drop}<button type="button" class="drop" title={t('removeStyle')} aria-label="{t('removeStyle')}: {title}" onclick={() => ed.dropStyle(name)}><Icon name="x" size={11} /></button>{/if}
  </div>
{/snippet}

<div>
  <h3 class="label">{t('styles')}</h3>
  <div class="presets">
    {#each STYLES as [key] (key)}{@render preset(key, t(key as Key), ed.ready(key))}{/each}
    {#each ed.settings.styles as s (s.name)}{@render preset(s.name, s.name, s.fx, true)}{/each}
  </div>
  {#if !own}<button type="button" class="keep" onclick={() => ed.keepStyle()}>{t('saveStyle')}</button>{/if}
</div>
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
    <div class="fall">
      <div class="dirs" role="group" aria-label={t('lightTo')}>
        {#each dirs as d (d.join())}
          <button type="button" class="choice" aria-label={dirName(d)} title={dirName(d)} aria-pressed={fx.shadow.dir[0] === d[0] && fx.shadow.dir[1] === d[1]} onclick={() => ed.setFx('shadow', { dir: d })}><span></span></button>
        {/each}
      </div>
      <span class="muted small">{t('lightTo')}</span>
    </div>
    <Slider name={t('distance')} value={fx.shadow.dist} min={0} max={40} set={(dist) => ed.setFx('shadow', { dist })} />
    <Slider name={t('softness')} value={fx.shadow.blur} min={0} max={40} set={(blur) => ed.setFx('shadow', { blur })} />
    <Slider name={t('strength')} value={fx.shadow.op} min={10} max={90} set={(op) => ed.setFx('shadow', { op })} />
    <Swatches value={fx.shadow.c} pick={(c) => ed.setFx('shadow', { c })} />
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
  .presets {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 6px;
  }
  .preset {
    position: relative;
    min-width: 0;
  }
  .preset .choice {
    width: 100%;
    height: 62px;
    padding: 5px 2px 4px;
    flex-direction: column;
    gap: 4px;
    font-size: 11.5px;
    white-space: nowrap;
    overflow: hidden;
  }
  .paper {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 52px;
    height: 34px;
    flex: none;
    border-radius: 4px;
  }
  .paper span {
    display: block;
    width: 30px;
    height: 19px;
    background: linear-gradient(#4e7364 0 5px, #ffffff 5px);
  }
  .drop {
    position: absolute;
    right: -4px;
    top: -4px;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 9px;
    background: var(--surface);
    display: none;
    align-items: center;
    justify-content: center;
  }
  .preset:hover .drop,
  .drop:focus-visible {
    display: flex;
  }
  .keep {
    width: 100%;
    height: 32px;
    margin-top: 6px;
    border: 1px dashed var(--border-strong);
    border-radius: 9px;
    background: transparent;
    font-size: 12.5px;
  }
  .keep:hover {
    background: var(--surface-2);
  }
  .sections {
    border-bottom: 1px solid var(--border);
  }
  .small {
    margin: 0;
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
