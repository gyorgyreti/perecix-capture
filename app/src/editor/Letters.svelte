<script lang="ts">
  // The settings of the letters of a text or a bubble.
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import { SHADE, type Align, type Valign } from './doc';
  import Fonts from './Fonts.svelte';
  import Section from './Section.svelte';
  import Shade from './Shade.svelte';
  import Slider from './Slider.svelte';
  import { TEXT_SIZES, type Editor } from './state.svelte';
  import Swatches from './Swatches.svelte';
  import { lineOf, turnedTo } from './text';
  let { ed }: { ed: Editor } = $props();
  const s = $derived(ed.shape), k = $derived(ed.kind as 'text' | 'bubble'), l = $derived(ed.look), line = $derived(l.line ?? lineOf({ k, id: '', x1: 0, y1: 0, x2: 0, y2: 0 })), shade = $derived(l.shade ?? SHADE);
  const styles = $derived([['bold', l.bold !== false], ['italic', !!l.italic], ['under', !!l.under]] as const);
  const across: [Align, IconName, Key][] = [['left', 'alignLeft', 'left'], ['center', 'alignCenter', 'center'], ['right', 'alignRight', 'right']];
  const down: [Valign, IconName, Key][] = [['top', 'alignTop', 'top'], ['middle', 'alignMiddle', 'center'], ['bottom', 'alignBottom', 'bottom']];
  const valign = $derived(l.valign ?? (k === 'bubble' ? 'middle' : 'top'));
</script>

<div>
  <h3 class="label">{t('font')}</h3>
  <Fonts {ed} />
</div>
<div>
  <h3 class="label">{t('textSize')}</h3>
  <div class="row">
    {#each [12, 16, 21] as px, i (px)}<button type="button" class="choice" aria-label={t((['small', 'medium', 'large'] as const)[i])} title={t((['small', 'medium', 'large'] as const)[i])} aria-pressed={Math.abs(l.size - TEXT_SIZES[i]) < 0.5} onclick={() => ed.setLook({ size: TEXT_SIZES[i] })} style="font-size: {px}px; font-weight: 700">A</button>{/each}
  </div>
  <div class="below"><Slider name={t('exactly')} value={l.size} min={8} max={120} set={(size) => ed.setLook({ size }, 'size')} /></div>
</div>
<div>
  <h3 class="label">{t('look')}</h3>
  <div class="row">
    {#each styles as [n, on] (n)}<button type="button" class={['choice', n]} aria-label={t(n)} title={t(n)} aria-pressed={on} onclick={() => ed.setLook({ [n]: !on })}>{t(`${n}Letter`)}</button>{/each}
  </div>
</div>
<div>
  <h3 class="label">{t('align')}</h3>
  <div class="row">
    {#each across as [v, icon, name] (v)}<button type="button" class="choice" aria-label={t(name)} title={t(name)} aria-pressed={(l.align ?? 'left') === v} onclick={() => ed.setLook({ align: v })}><Icon name={icon} /></button>{/each}
    <span class="gap"></span>
    {#each down as [v, icon, name] (v)}<button type="button" class="choice" aria-label={t(name)} title={t(name)} aria-pressed={valign === v} onclick={() => ed.setLook({ valign: v })}><Icon name={icon} /></button>{/each}
  </div>
  {#if s && !s.box}<p class="muted">{t('alignHint')}</p>{/if}
</div>
<div class="sections">
  <Section name={t('outline')} on={line.on} flip={(on) => ed.setLook({ line: { ...line, on } })}>
    <Swatches value={line.c} pick={(c) => ed.setLook({ line: { ...line, c, on: true } }, 'line')} />
    <button type="button" class="choice" aria-pressed={!line.c} onclick={() => ed.setLook({ line: { ...line, c: '', on: true } })}>{t('autoColor')}</button>
    <Slider name={t('width')} value={line.w} min={1} max={30} set={(w) => ed.setLook({ line: { ...line, w, on: true } }, 'line')} />
  </Section>
  <Section name={t('shadow')} on={shade.on} flip={(on) => ed.setLook({ shade: { ...shade, on } })}>
    <Shade value={shade} set={(change) => ed.setLook({ shade: { ...shade, ...change, on: true } }, 'shade')} />
  </Section>
  <Section name={t('advanced')}>
    <Slider name={t('opacity')} value={l.op ?? 100} min={10} max={100} set={(op) => ed.setLook({ op }, 'op')} />
    <Slider name={t('padding')} value={l.pad ?? 0} min={0} max={60} set={(pad) => ed.setLook({ pad }, 'pad')} />
  </Section>
</div>
{#if s?.rot}<button type="button" class="btn" onclick={() => ed.reshape(s.id, (q) => turnedTo(q, 0))}>{t('straighten')}</button>{/if}
{#if s?.box}<button type="button" class="btn" onclick={() => ed.reshape(s.id, ({ box: _, ...free }) => free)}>{t('fitBox')}</button>{/if}

<style>
  .row {
    display: flex;
    gap: 6px;
  }
  .row .choice {
    flex: 1;
    padding: 0 4px;
  }
  .below {
    margin-top: 8px;
  }
  .gap {
    width: 2px;
  }
  .bold {
    font-weight: 800;
  }
  .italic {
    font-family: Georgia, 'Times New Roman', serif;
    font-style: italic;
  }
  .under {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  p {
    margin: 6px 0 0;
    font-size: 12.5px;
  }
  .sections {
    border-bottom: 1px solid var(--border);
  }
</style>
