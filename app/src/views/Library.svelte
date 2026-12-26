<script lang="ts">
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import { api, type AppItem } from '../lib/api';
  import { appHost } from '../lib/app-host';
  import { app, keyLabel } from '../lib/info.svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import Logo from '../lib/Logo.svelte';
  import { clock, FPS } from '../lib/time';
  import { t, ui } from '../lib/ui.svelte';
  import { byDay, found, programs, SPANS, type Span } from './find';
  import Settings from './Settings.svelte';

  let { page, open, turn }: { page: 'library' | 'settings'; open: (id: string) => void; turn: (page: 'library' | 'settings') => void } = $props();

  let items = $state.raw<AppItem[]>([]), loaded = $state(false), group = $state('all'), words = $state(''), span = $state<Span>('any');
  let menu = $state(''), naming = $state(''), asking = $state(''), problem = $state(''), files = $state<HTMLInputElement>();

  const apps = $derived(programs(items));
  const shown = $derived(byDay(found(items, group, words, span)));
  const groups = $derived<[string, string, IconName, number][]>([
    ['all', t('everything'), 'grid', items.length],
    ['picture', t('pictures'), 'img', items.filter((i) => !i.film).length],
    ['film', t('videos'), 'video', items.filter((i) => i.film).length],
    ['web', t('web'), 'globe', items.filter((i) => i.url).length],
    ...apps.map(([name, n]) => [`app:${name}`, name, 'window', n] as [string, string, IconName, number]),
  ]);
  const spans: Record<Span, () => string> = { any: () => t('anyTime'), today: () => t('today'), '7': () => t('last7'), '30': () => t('last30') };

  async function refresh() {
    items = await api.items();
    loaded = true;
    if (!groups.some((g) => g[0] === group)) group = 'all';
  }
  onMount(() => {
    void refresh();
    const off = listen('library', refresh);
    return () => void off.then((f) => f());
  });

  function dayName(day: number) {
    const today = new Date().setHours(0, 0, 0, 0);
    if (day === today) return t('today');
    if (day === new Date(today).setDate(new Date(today).getDate() - 1)) return t('yesterday');
    return new Intl.DateTimeFormat(ui.lang, { dateStyle: 'long' }).format(day);
  }
  const time = (ms: number) => new Intl.DateTimeFormat(ui.lang, { timeStyle: 'short' }).format(ms);
  const source = (i: AppItem) => {
    try {
      return i.url ? new URL(i.url).hostname : i.app;
    } catch {
      return i.app;
    }
  };

  async function act(f: () => Promise<unknown>) {
    menu = naming = asking = problem = '';
    try {
      await f();
    } catch (e) {
      console.error(e);
      problem = t('failed');
    }
  }
  const rename = (i: AppItem, name: string) => name.trim() && name.trim() !== i.name ? act(() => api.rename(i.id, name)) : (naming = '');
  async function chosen() {
    const f = files?.files?.[0];
    if (files) files.value = '';
    if (f) await add(f, f.name.replace(/\.\w+$/, ''));
  }
  const add = (f: Blob, name: string) => act(async () => open((await appHost(() => {}).add(f, name)).id));
  function drop(e: DragEvent) {
    e.preventDefault();
    const f = [...(e.dataTransfer?.files ?? [])].find((q) => q.type.startsWith('image/'));
    if (f) void add(f, f.name.replace(/\.\w+$/, ''));
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') menu = naming = asking = '';
    if ((e.metaKey || e.ctrlKey) && e.key === 'v' && page === 'library' && !(e.target as HTMLElement).closest('input')) {
      e.preventDefault();
      void api.capture('clipboard');
    }
  }
  const focus = (n: HTMLInputElement) => n.select();
</script>

<svelte:window onkeydown={keydown} onpointerdown={(e) => menu && !(e.target as HTMLElement).closest('.menu, .dots') && (menu = '')} />

<div class="page">
  <nav aria-label={t('views')}>
    <div class="logo"><Logo /></div>
    {#each groups as [id, name, icon, n], i (id)}
      {#if i === 4}<h2>{t('apps')}</h2>{/if}
      <button type="button" aria-pressed={page === 'library' && group === id} onclick={() => { group = id; turn('library'); }}><Icon name={icon} /><span class="name">{name}</span><span class="count">{n}</span></button>
    {/each}
    <span class="gap"></span>
    <button type="button" aria-pressed={page === 'settings'} onclick={() => turn('settings')}><Icon name="settings" /><span class="name">{t('settings')}</span></button>
  </nav>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <main ondragover={(e) => e.preventDefault()} ondrop={drop}>
    {#if page === 'settings'}
      <Settings />
    {:else}
      <div class="head">
        <button type="button" class="btn primary" onclick={() => api.capture('bar', 0, true)}><Icon name="camera" />{t('newPicture')}</button>
        <button type="button" class="btn" onclick={() => api.capture('video', 0, true)}><Icon name="video" />{t('newVideo')}</button>
        <button type="button" class="btn" onclick={() => files?.click()}><Icon name="folder" />{t('openFile')}</button>
        <button type="button" class="btn" onclick={() => api.capture('clipboard')}><Icon name="clipboard" />{t('openClipboard')}</button>
        <span class="gap"></span>
        <input class="input" type="search" aria-label={t('search')} placeholder={t('search')} bind:value={words} />
        <select class="input" aria-label={t('when')} bind:value={span}>{#each SPANS as s (s)}<option value={s}>{spans[s]()}</option>{/each}</select>
      </div>
      {#if problem}<p class="error" role="alert">{problem}</p>{/if}
      {#each shown as [day, list] (day)}
        <h1>{dayName(day)}</h1>
        <div class="grid">
          {#each list as i (i.id)}
            <article>
              <button type="button" class="picture" aria-label="{t('open')}: {i.name}" onclick={() => open(i.id)}><img src={api.thumb(i)} alt="" loading="lazy" draggable="false" />{#if i.film}<span class="length"><Icon name="play" size={11} />{clock(i.film.pictures / FPS)}</span>{/if}</button>
              <div class="about">
                {#if naming === i.id}
                  <input class="input" aria-label={t('name')} value={i.name} {@attach focus} onblur={(e) => naming && rename(i, e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                {:else}
                  <span class="words"><b title={i.name}>{i.name}</b><span class="muted">{[time(i.at), `${i.w} × ${i.h}`, source(i)].filter(Boolean).join(' · ')}</span></span>
                  <button type="button" class="icon-btn dots" aria-label="{t('more')}: {i.name}" aria-expanded={menu === i.id} onclick={() => (menu = menu === i.id ? '' : i.id)}><Icon name="dots" /></button>
                {/if}
              </div>
              {#if menu === i.id}
                <div class="menu">
                  <button type="button" onclick={() => { menu = ''; naming = i.id; }}><Icon name="edit" />{t('rename')}</button>
                  <button type="button" onclick={() => act(() => api.show(i.id))}><Icon name="folder" />{t('showFile')}</button>
                  <button type="button" class="danger" onclick={() => { menu = ''; asking = i.id; }}><Icon name="trash" />{t('toTrash')}</button>
                </div>
              {/if}
              {#if asking === i.id}
                <div class="ask" role="alertdialog" aria-label={t('toTrash')}>
                  <p>{t('askTrash', { name: i.name })}</p>
                  <div><button type="button" class="btn small" onclick={() => (asking = '')}>{t('cancel')}</button><button type="button" class="btn small danger" onclick={() => act(() => api.trash(i.id))}>{t('toTrash')}</button></div>
                </div>
              {/if}
            </article>
          {/each}
        </div>
      {:else}
        {#if loaded}
          <div class="empty">
            {#if items.length}<p>{t(group === 'film' && !items.some((i) => i.film) ? 'noVideos' : 'noMatch')}</p>{:else}
              <p><b>{t('noPictures')}</b></p>
              <p class="muted">{t('noPicturesHint', { key: keyLabel(app.info.settings.hotkeys.area || app.info.settings.hotkeys.bar || 'ctrl+shift+1') })}</p>
            {/if}
          </div>
        {/if}
      {/each}
    {/if}
  </main>
  <input bind:this={files} type="file" accept="image/*" hidden onchange={chosen} />
</div>

<style>
  .page {
    height: 100vh;
    display: flex;
  }
  nav {
    width: 220px;
    flex: none;
    padding: 14px 10px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-right: 1px solid var(--nav-border);
    background: var(--nav-bg);
    color: var(--nav-text);
  }
  .logo {
    padding: 2px 8px 16px;
  }
  nav h2 {
    margin: 14px 10px 4px;
    color: var(--nav-muted);
    font-size: 12.5px;
    font-weight: 600;
  }
  nav button {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 38px;
    flex: none;
    padding: 8px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    text-align: left;
  }
  nav button:hover {
    background: var(--nav-hover);
  }
  nav button[aria-pressed='true'] {
    background: var(--nav-active);
    color: var(--accent-ink);
    font-weight: 600;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    font-size: 12.5px;
    font-weight: 400;
  }
  .gap {
    flex: 1;
  }
  main {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 18px 22px 40px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 20px;
  }
  .head .input {
    height: 36px;
  }
  input[type='search'] {
    flex: 1 1 190px;
    max-width: 290px;
  }
  h1 {
    margin: 0 0 10px;
    font-size: 15px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 16px;
    margin-bottom: 26px;
  }
  article {
    position: relative;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
  }
  article:hover {
    border-color: var(--border-strong);
  }
  .length {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 1px 7px;
    border-radius: 5px;
    background: rgba(20, 20, 20, 0.82);
    color: #ffffff;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .picture {
    position: relative;
    display: block;
    width: 100%;
    height: 150px;
    padding: 0;
    border: 0;
    border-bottom: 1px solid var(--border);
    border-radius: 11px 11px 0 0;
    background: var(--stage);
    overflow: hidden;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }
  .about {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 58px;
    padding: 8px 8px 8px 13px;
  }
  .about .input {
    width: 100%;
    height: 34px;
    margin-left: -5px;
  }
  .words {
    flex: 1;
    min-width: 0;
  }
  .words > * {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .words b {
    font-weight: 600;
  }
  .words .muted {
    font-size: 12.5px;
  }
  .menu {
    position: absolute;
    z-index: 5;
    right: 8px;
    bottom: 48px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    height: 36px;
    padding: 0 12px 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    white-space: nowrap;
  }
  .menu button:hover {
    background: var(--surface-2);
  }
  .menu .danger {
    color: var(--danger);
  }
  .ask {
    position: absolute;
    inset: 0;
    padding: 14px;
    border-radius: 11px;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 12px;
    text-align: center;
  }
  .ask p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .ask div {
    display: flex;
    justify-content: center;
    gap: 6px;
  }
  .empty {
    padding: 90px 0;
    text-align: center;
  }
  .empty p {
    margin: 0 0 6px;
  }
</style>
