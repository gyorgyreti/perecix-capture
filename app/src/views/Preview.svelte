<script lang="ts">
  // The small card in the corner after a capture. It goes away by itself, except while the pointer is on it.
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import { readDoc } from '../editor/doc';
  import { makeFile, type Format } from '../editor/export';
  import type { Opened } from '../editor/host';
  import { toAsset } from '../editor/state.svelte';
  import { api, type AppItem } from '../lib/api';
  import { load } from '../lib/app-host';
  import { app } from '../lib/info.svelte';
  import Icon from '../lib/Icon.svelte';
  import { t, ui } from '../lib/ui.svelte';

  const STAYS = 10_000;
  let item = $state.raw<AppItem | null>(null), said = $state(''), bad = $state(false), over = $state(false), prepared = $state(false);
  let opened: Promise<Opened> | null = null, timer = 0, from: [number, number] | null = null;

  async function file(format: Format): Promise<Blob> {
    const o = await opened!, doc = readDoc(o.doc)!, assets = new Map();
    for (const [name, blob] of o.assets) assets.set(name, await toAsset(blob));
    const date = new Intl.DateTimeFormat(ui.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(o.at);
    return makeFile(doc, assets, format, { title: o.title || o.name, url: o.url, date }, { kind: 'one', notes: app.info.settings.pdf_notes });
  }

  async function show() {
    try {
      const next = await api.previewItem();
      item = next;
      said = '';
      prepared = false;
      opened = load(next.id);
      await api.ready();
      wait();
      await api.dragPrepare(await file('png'), next.id);
      if (item === next) prepared = true;
    } catch (e) {
      console.error(e);
      if (!item) void api.previewClose();
    }
  }
  function wait() {
    clearTimeout(timer);
    if (!over) timer = window.setTimeout(() => void api.previewClose(), STAYS);
  }

  onMount(() => {
    void show();
    const offs = [listen('preview', show), listen<boolean>('dragged', (e) => (e.payload ? void api.previewClose() : wait()))];
    return () => {
      clearTimeout(timer);
      offs.forEach((o) => void o.then((f) => f()));
    };
  });

  async function act(f: () => Promise<string>) {
    try {
      said = await f();
      bad = false;
    } catch (e) {
      console.error(e);
      said = typeof e === 'string' ? e : t('failed');
      bad = true;
    }
    wait();
  }
  const copy = () => act(async () => (await api.copy(await file('png')), t('copied')));
  const save = () => act(async () => {
    // The next picture may arrive while this one is being made.
    const f = app.info.settings.format, { id } = item!;
    return `${t('savedTo')}: ${await api.save(await file(f), id, f, false)}`;
  });
  function edit() {
    void api.openView('editor', item!.id);
    void api.previewClose();
  }

  function move(e: PointerEvent) {
    if (!from || !prepared || Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5) return;
    from = null;
    clearTimeout(timer);
    void api.dragOut(item!.id).catch(console.error);
  }
</script>

<svelte:window onpointerup={() => (from = null)} onkeydown={(e) => e.key === 'Escape' && api.previewClose()} />

{#if item}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <section aria-label={t('pictureReady')} onpointerenter={() => { over = true; clearTimeout(timer); }} onpointerleave={() => { over = false; wait(); }}>
    <div class="picture" onpointerdown={(e) => e.button === 0 && (from = [e.clientX, e.clientY])} onpointermove={move} ondblclick={edit}>
      <img src={api.thumb(item)} alt={item.name} draggable="false" />
    </div>
    <div class="head">
      <p><b class={[bad && 'error']} role="status">{said || t('pictureReady')}</b><span class="muted">{t('dragOut')}</span></p>
      <button type="button" class="icon-btn" aria-label={t('close')} title={t('close')} onclick={() => api.previewClose()}><Icon name="x" /></button>
    </div>
    <div class="two">
      <button type="button" class="btn" onclick={copy}><Icon name="copy" />{t('copy')}</button>
      <button type="button" class="btn" onclick={save}><Icon name="save" />{t('save')}</button>
    </div>
    <button type="button" class="btn primary" onclick={edit}><Icon name="edit" />{t('edit')}</button>
  </section>
{/if}

<style>
  section {
    position: fixed;
    right: 24px;
    bottom: 24px;
    width: 312px;
    padding: 13px;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface);
    box-shadow: 0 6px 20px rgba(20, 20, 20, 0.28);
  }
  .picture {
    height: 160px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--stage);
    overflow: hidden;
    cursor: grab;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
  }
  .head {
    display: flex;
    align-items: center;
    margin: 9px 0 9px 2px;
  }
  p {
    flex: 1;
    min-width: 0;
    margin: 0;
  }
  p > * {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  b {
    font-weight: 600;
  }
  .muted {
    font-size: 12.5px;
  }
  .two {
    display: flex;
    gap: 6px;
    margin-bottom: 6px;
  }
  .two .btn {
    flex: 1;
    min-width: 0;
    padding: 0 8px;
  }
  .primary {
    width: 100%;
    height: 40px;
  }
</style>
