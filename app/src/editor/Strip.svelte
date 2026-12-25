<script lang="ts">
  // The earlier pictures: a click opens one, dragging puts it on the open picture or beside it.
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/ui.svelte';
  import type { Item } from './host';
  import type { Editor } from './state.svelte';

  let { ed, onmove, ondrop, choose }: {
    ed: Editor; onmove: (item: Item, x: number, y: number) => void; ondrop: (item: Item | null, x: number, y: number) => void; choose: () => void;
  } = $props();
  let open = $state(localStorage.getItem('strip') !== 'closed');
  let from: { x: number; y: number; item: Item; on: boolean } | null = null, dragged = false;

  function fold() {
    open = !open;
    localStorage.setItem('strip', open ? 'open' : 'closed');
  }
  function down(e: PointerEvent, item: Item) {
    dragged = false;
    if (e.button !== 0) return;
    from = { x: e.clientX, y: e.clientY, item, on: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!from || !ed.doc) return;
    if (!from.on && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
    from.on = dragged = true;
    onmove(from.item, e.clientX, e.clientY);
  }
  function up(e: PointerEvent, ok = true) {
    if (from?.on) ondrop(ok ? from.item : null, e.clientX, e.clientY);
    from = null;
  }
</script>

<section aria-label={t('recent')}>
  <div class="head">
    <h2>{t('recent')}</h2>
    {#if open}<span class="muted hint">{t('recentHint')}</span>{/if}
    <span class="gap"></span>
    {#if ed.host.library}<button type="button" class="link" onclick={() => ed.host.library!()}>{t('all')}</button>{/if}
    <button type="button" class="link" aria-expanded={open} onclick={fold}>{t(open ? 'hide' : 'show')}</button>
  </div>
  {#if open}
    <div class="row">
      {#each ed.recent as p (p.id)}
        <div class="item">
          <button
            type="button" class="pic" title={p.name} aria-label="{p.name}{ed.item?.id === p.id ? `, ${t('isOpen')}` : ''}" aria-pressed={ed.item?.id === p.id}
            onpointerdown={(e) => down(e, p)} onpointermove={move} onpointerup={(e) => up(e)} onpointercancel={(e) => up(e, false)}
            onclick={() => !dragged && ed.open(p.id)}
          ><span class="thumb"><img src={ed.host.thumb(p)} alt="" draggable="false" loading="lazy" /></span><span class="name">{p.name}</span></button>
          {#if ed.doc && ed.item?.id !== p.id}<button type="button" class="on" title={t('putOn')} aria-label="{t('putOn')}: {p.name}" onclick={() => ed.putItem(p.id, 'on')}><Icon name="plus" size={14} /></button>{/if}
          {#if ed.host.remove && ed.item?.id !== p.id}<button type="button" class="on off" title={t('remove')} aria-label="{t('remove')}: {p.name}" onclick={() => confirm(t('askRemove', { name: p.name })) && ed.host.remove!(p).then(() => ed.refresh())}><Icon name="trash" size={14} /></button>{/if}
        </div>
      {/each}
      <button type="button" class="file" onclick={choose}><Icon name="folder" size={18} />{t('fromComputer')}</button>
    </div>
  {/if}
</section>

<style>
  section {
    flex: none;
    padding: 8px 14px 10px;
    border-top: 1px solid var(--border);
    background: var(--surface);
  }
  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 30px;
  }
  h2 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .hint {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
  }
  .gap {
    flex: 1;
  }
  .link {
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    font-size: 13px;
    white-space: nowrap;
  }
  .link:hover {
    background: var(--surface-2);
  }
  .row {
    display: flex;
    gap: 10px;
    padding: 3px;
    overflow-x: auto;
  }
  .item {
    position: relative;
    width: 124px;
    flex: none;
  }
  .pic {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    touch-action: none;
  }
  .thumb {
    display: block;
    height: 70px;
    border: 1px solid var(--border-strong);
    border-radius: 7px;
    overflow: hidden;
    background: var(--stage);
  }
  .pic:hover .thumb,
  .pic[aria-pressed='true'] .thumb {
    border-color: var(--accent-line);
  }
  .pic[aria-pressed='true'] .thumb {
    box-shadow: 0 0 0 1px var(--accent-line);
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
    user-select: none;
    -webkit-user-drag: none;
  }
  .name {
    display: block;
    margin-top: 3px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }
  .on {
    position: absolute;
    right: 5px;
    top: 5px;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 7px;
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
  }
  .off {
    right: 35px;
  }
  .item:hover .on,
  .on:focus-visible {
    opacity: 1;
  }
  .file {
    width: 112px;
    height: 70px;
    flex: none;
    border: 1px dashed var(--border-strong);
    border-radius: 7px;
    background: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    font-size: 12.5px;
  }
  .file:hover {
    background: var(--surface-2);
  }
</style>
