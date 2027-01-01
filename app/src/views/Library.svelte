<script lang="ts">
  import { listen } from '@tauri-apps/api/event';
  import AppWindow from 'perecix-common/AppWindow.svelte';
  import Card from 'perecix-common/Card.svelte';
  import Cards from 'perecix-common/Cards.svelte';
  import Confirm from 'perecix-common/Confirm.svelte';
  import EmptyState from 'perecix-common/EmptyState.svelte';
  import MessageBar from 'perecix-common/MessageBar.svelte';
  import NavItem from 'perecix-common/NavItem.svelte';
  import NavTitle from 'perecix-common/NavTitle.svelte';
  import Toolbar from 'perecix-common/Toolbar.svelte';
  import { onMount } from 'svelte';
  import { api, type AppItem } from '../lib/api';
  import { appHost } from '../lib/app-host';
  import { app, keyLabel, printScreen } from '../lib/info.svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import Logo from '../lib/Logo.svelte';
  import { clock, FPS } from '../lib/time';
  import { t, ui } from '../lib/ui.svelte';
  import { byDay, found, programs, SPANS, type Span } from './find';
  import Settings from './Settings.svelte';

  let { page, open, turn }: { page: 'library' | 'settings'; open: (id: string) => void; turn: (page: 'library' | 'settings') => void } = $props();

  let items = $state.raw<AppItem[]>([]), loaded = $state(false), group = $state('all'), words = $state(''), span = $state<Span>('any');
  const print = $derived(printScreen());
  let printLater = $state(false);
  let menu = $state(''), naming = $state(''), asking = $state(''), problem = $state(''), files = $state<HTMLInputElement>();
  let update = $state.raw<{ version: string } | null>(null), later = $state(false), installing = $state(false), percent = $state<number | null>(null), updateProblem = $state('');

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
    void api.updatePending().then((v) => (update ??= v));
    const offs = [
      listen('library', refresh),
      listen<{ version: string } | null>('update', (e) => { update = e.payload; later = false; }),
      listen<number | null>('update-progress', (e) => (percent = e.payload)),
    ];
    return () => offs.forEach((o) => void o.then((f) => f()));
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
  async function install() {
    installing = true;
    updateProblem = '';
    try {
      await api.updateInstall();
    } catch (e) {
      updateProblem = typeof e === 'string' ? e : t('failed');
    }
    installing = false;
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

<svelte:window onkeydown={keydown} ondragover={(e) => e.preventDefault()} ondrop={drop} onpointerdown={(e) => menu && !(e.target as HTMLElement).closest('.menu, .dots') && (menu = '')} />

<AppWindow navLabel={t('views')}>
  {#snippet logo()}<Logo />{/snippet}
  {#snippet nav()}
    {#each groups as [id, name, sign, n], i (id)}
      {#if i === 4}<NavTitle text={t('apps')} />{/if}
      <NavItem text={name} count={n} active={page === 'library' && group === id} onclick={() => { group = id; turn('library'); }}>{#snippet icon()}<Icon name={sign} />{/snippet}</NavItem>
    {/each}
  {/snippet}
  {#snippet foot()}
    <NavItem text={t('settings')} active={page === 'settings'} onclick={() => turn('settings')}>{#snippet icon()}<Icon name="settings" />{/snippet}</NavItem>
  {/snippet}
  {#snippet messages()}
    {#if update && !later}
      <MessageBar><b>{t('updateReady', { v: update.version })}</b><br />{updateProblem || t('updateText')}
        {#snippet buttons()}
          {#if !installing}<button type="button" class="btn small" onclick={() => (later = true)}>{t('later')}</button>{/if}
          <button type="button" class="btn small primary" disabled={installing} onclick={install}>{installing ? `${t('updating')} ${percent === null ? '' : `${percent}%`}` : t('updateNow')}</button>
        {/snippet}
      </MessageBar>
    {/if}
    {#if print && !printLater}
      <MessageBar kind="warn">{t(print === 'taken' ? 'printTaken' : 'printSnipping')}{#if app.info.spare}{' '}{t('printSpare', { key: keyLabel(app.info.spare) })}{/if}
        {#snippet buttons()}
          <button type="button" class="btn small" onclick={() => (printLater = true)}>{t('later')}</button>
          {#if app.info.snipping}<button type="button" class="btn small" onclick={() => act(api.keyboardSettings)}>{t('printWindows')}</button>{/if}
          {#if page === 'library'}<button type="button" class="btn small" onclick={() => turn('settings')}>{t('settings')}</button>{/if}
        {/snippet}
      </MessageBar>
    {/if}
    {#if problem && page === 'library'}<MessageBar kind="bad">{problem}</MessageBar>{/if}
  {/snippet}

  {#if page === 'settings'}
    <Settings found={(v) => { update = v; later = false; }} />
  {:else}
    <Toolbar>
      <button type="button" class="btn primary" onclick={() => api.capture('bar', 0, true)}><Icon name="camera" />{t('screenshot')}</button>
      <button type="button" class="btn" onclick={() => api.capture('video', 0, true)}><Icon name="video" />{t('recordVideo')}</button>
      <button type="button" class="btn" onclick={() => files?.click()}><Icon name="folder" />{t('openFile')}</button>
      <button type="button" class="btn" onclick={() => api.capture('clipboard')}><Icon name="clipboard" />{t('openClipboard')}</button>
      {#snippet end()}
        <input class="input" type="search" aria-label={t('search')} placeholder={t('search')} bind:value={words} />
        <select class="input" aria-label={t('when')} bind:value={span}>{#each SPANS as s (s)}<option value={s}>{spans[s]()}</option>{/each}</select>
      {/snippet}
    </Toolbar>
    {#each shown as [day, list] (day)}
      <section>
        <h1>{dayName(day)}</h1>
        <Cards>
          {#each list as i (i.id)}
            <Card>
              <button type="button" class="picture" aria-label="{t('open')}: {i.name}" onclick={() => open(i.id)}><img src={api.thumb(i)} alt="" loading="lazy" draggable="false" />{#if i.film}<span class="length"><Icon name="play" size={11} />{clock(i.film.pictures / FPS)}</span>{/if}</button>
              {#if menu === i.id}
                <div class="menu">
                  <button type="button" onclick={() => { menu = ''; naming = i.id; }}><Icon name="edit" />{t('rename')}</button>
                  <button type="button" onclick={() => act(() => api.show(i.id))}><Icon name="folder" />{t('showFile')}</button>
                  <button type="button" class="danger" onclick={() => { menu = ''; asking = i.id; }}><Icon name="trash" />{t('toTrash')}</button>
                </div>
              {/if}
              {#snippet foot()}
                {#if asking === i.id}
                  <Confirm text={t('askTrash', { name: i.name })} yes={t('toTrash')} no={t('cancel')} onyes={() => act(() => api.trash(i.id))} onno={() => (asking = '')} />
                {:else if naming === i.id}
                  <input class="input name" aria-label={t('name')} value={i.name} {@attach focus} onblur={(e) => naming && rename(i, e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                {:else}
                  <span class="words"><b title={i.name}>{i.name}</b><span class="muted">{[time(i.at), `${i.w} × ${i.h}`, source(i)].filter(Boolean).join(' · ')}</span></span>
                  <button type="button" class="icon-btn dots" aria-label="{t('more')}: {i.name}" aria-expanded={menu === i.id} onclick={() => (menu = menu === i.id ? '' : i.id)}><Icon name="dots" /></button>
                {/if}
              {/snippet}
            </Card>
          {/each}
        </Cards>
      </section>
    {:else}
      {#if loaded}
        {#if items.length}<EmptyState text={t(group === 'film' && !items.some((i) => i.film) ? 'noVideos' : 'noMatch')} />
        {:else}<EmptyState text={t('noPictures')} hint={t('noPicturesHint', { key: keyLabel((print && app.info.spare) || app.info.settings.hotkeys.area || app.info.settings.hotkeys.bar || 'ctrl+shift+1') })} />{/if}
      {/if}
    {/each}
  {/if}
</AppWindow>
<input bind:this={files} type="file" accept="image/*" hidden onchange={chosen} />

<style>
  h1 {
    margin: 0 0 10px;
    font-size: 15px;
  }
  section {
    margin-bottom: 26px;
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
  .name {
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
</style>
