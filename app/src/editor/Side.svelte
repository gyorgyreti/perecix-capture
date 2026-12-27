<script lang="ts">
  // The settings of the chosen tool or shape.
  import type { Snippet } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import { addSpace, ENDS, hasEmpty, hasHoles, isCropped, savedSize, STAMPS, type End } from './doc';
  import EdgeShape from './EdgeShape.svelte';
  import Slider from './Slider.svelte';
  import Effects from './Effects.svelte';
  import Letters from './Letters.svelte';
  import { drawStamp } from './render';
  import { canBeHand, hasWidth, isColored, STEP_SIZES, WIDTHS, type Editor } from './state.svelte';
  import Swatches from './Swatches.svelte';
  import { isText } from './text';

  let { ed, write, first }: { ed: Editor; write: (id: string) => void; first?: Snippet } = $props();
  const s = $derived(ed.shape), k = $derived(ed.kind), doc = $derived(ed.doc!), unit = $derived(doc.unit);
  const size = $derived(savedSize(doc));
  const levels = ['thin', 'medium', 'thick'] as const;
  const near = (v: number | undefined, all: number[], i: number) => (v === undefined ? i : all.findIndex((a) => Math.abs(a * unit - v) < 0.5 * unit));
  const widthAt = $derived(near(s?.w, WIDTHS, ed.width));
  const sizeAt = $derived(near(s?.k === 'step' ? s.size : undefined, STEP_SIZES, ed.size));
  const hand = $derived(s ? !!s.hand : ed.hand);
  const ends = $derived((s?.k === 'arrow' && s.ends) || ed.ends), oval = $derived(s?.k === 'spot' ? !!s.oval : ed.oval);
  let room = $state(120), sides = $state({ t: false, r: true, b: false, l: false });
  const names = { t: 'top', r: 'right', b: 'bottom', l: 'left' } as const;

  /** The ends as small pictures: the line comes from the left. */
  const heads: Record<End, [d: string, fill: boolean]> = {
    none: ['M3 10H25', false], arrow: ['M3 10H16M25.5 10 16 4.5V15.5z', true], sharp: ['M3 10H15M27.5 10 11 5 15.5 10 11 15z', true],
    dot: ['M3 10H20M25 10a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', true], ring: ['M3 10H16M25.5 10a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z', false],
  };
  const endNames = { none: 'endNone', arrow: 'endArrow', sharp: 'endSharp', dot: 'endDot', ring: 'endRing' } as const;

  function resize(w: number, h: number) {
    const [nw, nh] = size, scale = doc.scale * (w ? w / nw : h / nh);
    if (Number.isFinite(scale) && scale > 0) ed.change({ ...doc, scale: Math.max(0.02, Math.min(8, scale)) });
  }
  const stampIcon = (name: string) => (node: HTMLCanvasElement) => {
    const d = devicePixelRatio || 1;
    node.width = node.height = 26 * d;
    const ctx = node.getContext('2d')!;
    drawStamp(ctx, name, 0, 0, 26 * d);
  };
</script>

<div>
  <h2>{t(k as Key)}</h2>
  {#if !first}<p class="muted">{t(`${k}Hint` as Key)}</p>{/if}
</div>
{@render first?.()}

{#if isColored(k)}
  <div>
    <h3 class="label">{t('color')}</h3>
    <Swatches value={s?.c ?? ed.colorOf(k)} pick={(c) => ed.setColor(c)} />
  </div>
{/if}
{#if hasWidth(k)}
  <div>
    <h3 class="label">{t('width')}</h3>
    <div class="row">
      {#each levels as n, i (n)}
        <button type="button" class="choice" aria-label={t(n)} title={t(n)} aria-pressed={widthAt === i} onclick={() => ed.setWidth(i)}><span class="bar" style="height: {WIDTHS[i]}px"></span></button>
      {/each}
    </div>
  </div>
{/if}
{#if k === 'arrow'}
  {#each ['lineStart', 'lineEnd'] as const as which, i (which)}
    <div>
      <h3 class="label">{t(which)}</h3>
      <div class="row ends">
        {#each ENDS as e (e)}
          <button type="button" class="choice" aria-label={t(endNames[e])} title={t(endNames[e])} aria-pressed={ends[i] === e} onclick={() => ed.setEnd(i as 0 | 1, e)}>
            <svg width="30" height="20" viewBox="0 0 30 20" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill={heads[e][1] ? 'currentColor' : 'none'} style={i ? '' : 'transform: scaleX(-1)'} aria-hidden="true"><path d={heads[e][0]} /></svg>
          </button>
        {/each}
      </div>
    </div>
  {/each}
{/if}
{#if canBeHand(k)}
  <div>
    <h3 class="label">{t('look')}</h3>
    <div class="row">
      <button type="button" class="choice" aria-pressed={!hand} onclick={() => ed.setHand(false)}>{t('clean')}</button>
      <button type="button" class="choice" aria-pressed={hand} onclick={() => ed.setHand(true)}>{t('hand')}</button>
    </div>
    {#if hand}<div class="below"><Slider name={t('strength')} value={s?.rough ?? ed.rough} min={5} max={100} set={(v) => ed.setRough(v)} /></div>{/if}
  </div>
{/if}
{#if s?.bend}<button type="button" class="btn" onclick={() => ed.reshape(s.id, ({ bend: _, ...straight }) => straight)}>{t('straighten')}</button>{/if}
{#if k === 'spot'}
  <div>
    <h3 class="label">{t('form')}</h3>
    <div class="row">
      <button type="button" class="choice" aria-pressed={!oval} onclick={() => ed.setOval(false)}><Icon name="rect" />{t('formRect')}</button>
      <button type="button" class="choice" aria-pressed={oval} onclick={() => ed.setOval(true)}><Icon name="ellipse" />{t('formOval')}</button>
    </div>
  </div>
{/if}
{#if k === 'select'}
  {#if ed.area}
    <div class="list">
      <button type="button" class="btn" onclick={() => ed.copyArea()}><Icon name="copy" />{t('copy')}</button>
      <button type="button" class="btn" onclick={() => ed.cutArea()}><Icon name="cut" />{t('cutPart')}</button>
      <button type="button" class="btn" onclick={() => ed.crop(ed.area!)}><Icon name="crop" />{t('cropTo')}</button>
      <button type="button" class="btn danger" onclick={() => ed.erase()}><Icon name="trash" />{t('remove')}</button>
    </div>
    <p class="muted tight">{Math.round(ed.area[2])} × {Math.round(ed.area[3])} {t('pixels')}</p>
  {/if}
  {#if hasHoles(doc)}<button type="button" class="btn" onclick={() => ed.fillHoles()}>{t('fillHoles')}</button>{/if}
{/if}
{#if isText(k)}<Letters {ed} />{/if}
{#if k === 'step'}
  <div>
    <h3 class="label">{t('itemSize')}</h3>
    <div class="row">
      {#each [12, 16, 21] as px, i (px)}<button type="button" class="choice" aria-pressed={sizeAt === i} onclick={() => ed.setSize(i)} style="font-size: {px}px; font-weight: 700">1</button>{/each}
    </div>
  </div>
{/if}
{#if s && k === 'step'}
  <label><span class="label">{t('words')}</span><input class="input wide" maxlength="4" value={s.t} oninput={(e) => ed.update(s.id, { t: e.currentTarget.value }, 'text')} /></label>
{/if}
{#if s && isText(k) && !ed.writing}<button type="button" class="btn" onclick={() => write(s.id)}><Icon name="edit" />{t('edit')}</button>{/if}
{#if k === 'stamp'}
  <div class="stamps">
    {#each STAMPS as v (v)}<button type="button" class="choice" aria-label={v} aria-pressed={(s?.t ?? ed.stamp) === v} onclick={() => ed.setStamp(v)}><canvas {@attach stampIcon(v)} aria-hidden="true"></canvas></button>{/each}
  </div>
{/if}
{#if k === 'cover'}
  <div class="list">
    {#each ['solid', 'blur', 'mosaic'] as const as m (m)}
      <button type="button" class="choice" aria-pressed={(s?.mode ?? ed.cover) === m} onclick={() => ed.setCover(m)}><b>{t(m)}</b><span class="muted">{t(`${m}Hint`)}</span></button>
    {/each}
  </div>
{/if}

{#if k === 'band'}
  <div>
    <h3 class="label">{t('direction')}</h3>
    <div class="row">
      <button type="button" class="choice" aria-pressed={ed.bandDir === 'h'} onclick={() => (ed.bandDir = 'h')}>{t('horizontal')}</button>
      <button type="button" class="choice" aria-pressed={ed.bandDir === 'v'} onclick={() => (ed.bandDir = 'v')}>{t('vertical')}</button>
    </div>
  </div>
  <EdgeShape st={doc.cut.st} z={doc.cut.z} fade={false} set={(st) => st !== 'fade' && ed.change({ ...doc, cut: { ...doc.cut, st } })} setZ={(z) => ed.change({ ...doc, cut: { ...doc.cut, z } }, 'cut')} />
  {#if doc.cuts.length}<button type="button" class="btn" onclick={() => ed.change({ ...doc, cuts: [] })}>{t('partsBack')}</button>{/if}
{/if}
{#if k === 'crop'}
  <EdgeShape st={doc.fx.edge.st} z={doc.fx.edge.z} sides={doc.fx.edge.sides} set={(st) => ed.setFx('edge', { st })} setZ={(z) => ed.setFx('edge', { z })} setSide={(d, on) => ed.setFx('edge', { sides: { ...doc.fx.edge.sides, [d]: on } })} />
  {#if isCropped(doc)}<button type="button" class="btn" onclick={() => ed.uncrop()}>{t('wholeBack')}</button>{/if}
  <button type="button" class="btn" onclick={() => ed.pick('fx')}><Icon name="fx" />{t('moreFx')}</button>
{/if}
{#if k === 'size'}
  <div>
    <h3 class="label">{t('dimensions')}</h3>
    <div class="row">
      <label class="num">{t('widthPx')}<input class="input" type="number" min="1" value={size[0]} onchange={(e) => resize(Number(e.currentTarget.value), 0)} /></label>
      <label class="num">{t('heightPx')}<input class="input" type="number" min="1" value={size[1]} onchange={(e) => resize(0, Number(e.currentTarget.value))} /></label>
    </div>
    <div class="row below">
      {#each [25, 50, 100, 200] as p (p)}<button type="button" class="choice" aria-pressed={Math.abs(doc.scale - p / 100) < 0.001} onclick={() => ed.change({ ...doc, scale: p / 100 })}>{p}%</button>{/each}
    </div>
  </div>
  <div>
    <h3 class="label">{t('turn')}</h3>
    <div class="row">
      {#each [['left', 'turnLeft'], ['right', 'turnRight'], ['mirror', 'mirror']] as const as [how, name] (how)}
        <button type="button" class="choice" aria-label={t(name)} title={t(name)} onclick={() => ed.turn(how)}><Icon name={how} size={18} /></button>
      {/each}
    </div>
  </div>
  <div>
    <h3 class="label">{t('space')}</h3>
    <p class="muted tight">{t('spaceHint')}</p>
    <div class="row below">
      {#each ['t', 'r', 'b', 'l'] as const as d (d)}<button type="button" class="choice" aria-pressed={sides[d]} onclick={() => (sides[d] = !sides[d])}>{t(names[d])}</button>{/each}
    </div>
    <div class="row below">
      <input class="input num" type="number" min="1" max="4000" aria-label={t('pixels')} bind:value={room} />
      <button type="button" class="btn" disabled={!room || !Object.values(sides).some(Boolean)} onclick={() => {
        const v = (d: keyof typeof sides) => (sides[d] ? room * unit : 0);
        ed.change(addSpace(doc, v('t'), v('r'), v('b'), v('l')));
      }}>{t('add')}</button>
    </div>
    {#if hasEmpty(doc)}
      <h3 class="label below">{t('spaceColor')}</h3>
      <Swatches value={doc.paper} pick={(paper) => ed.change({ ...doc, paper }, 'paper')} />
      <button type="button" class="choice clear" aria-pressed={!doc.paper} onclick={() => ed.change({ ...doc, paper: '' })}><span></span>{t('transparent')}</button>
    {/if}
  </div>
{/if}
{#if k === 'fx' || k === 'img'}<Effects {ed} />{/if}

{#if s}
  <div class="row end">
    <button type="button" class="btn" onclick={() => ed.duplicate()}><Icon name="copy" />{t('duplicate')}</button>
    <button type="button" class="btn danger" onclick={() => ed.remove()}><Icon name="trash" />{t('remove')}</button>
  </div>
{/if}
<p class="muted foot">{size[0]} × {size[1]} {t('pixels')}<br />{t('editable')}</p>

<style>
  h2 {
    margin: 0;
    font-size: 16px;
  }
  p {
    margin: 4px 0 0;
    font-size: 13px;
  }
  .tight {
    margin: -4px 0 0;
    font-size: 12.5px;
  }
  .row {
    display: flex;
    gap: 6px;
  }
  .row .choice {
    flex: 1;
    font-size: 12.5px;
    padding: 0 4px;
  }
  .row .btn {
    flex: 1;
    padding: 0 8px;
  }
  .below {
    margin-top: 8px;
  }
  .bar {
    width: 28px;
    border-radius: 4px;
    background: currentColor;
  }
  .ends .choice {
    padding: 0;
  }
  .clear {
    width: 100%;
    margin-top: 8px;
    font-size: 12.5px;
  }
  .clear span {
    width: 18px;
    height: 18px;
    border-radius: 5px;
    background: repeating-conic-gradient(#c9cccf 0 25%, #ffffff 0 50%) 0 0 / 9px 9px;
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.45);
  }
  .stamps {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .stamps .choice {
    height: 42px;
    padding: 0;
  }
  .stamps canvas {
    width: 26px;
    height: 26px;
    /* Emojis and the dark question mark stay readable in the dark theme too. */
    border-radius: 13px;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .list .choice {
    height: auto;
    padding: 9px 12px;
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    text-align: left;
  }
  .list span {
    font-size: 12.5px;
  }
  .num {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    color: var(--muted);
  }
  .num .input,
  .wide {
    width: 100%;
  }
  .num .input {
    margin-top: 3px;
    color: var(--text);
  }
  .foot {
    margin-top: auto;
    padding-top: 4px;
    font-size: 12.5px;
  }
</style>
