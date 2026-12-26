<script lang="ts">
  // A recorded video: parts can be taken out of it and put back, and what is left is saved as MP4 or GIF. The recording
  // itself is never changed.
  import { onMount, untrack } from 'svelte';
  import { api, type AppItem, type FilmDoc } from '../lib/api';
  import { app } from '../lib/info.svelte';
  import Icon from '../lib/Icon.svelte';
  import Logo from '../lib/Logo.svelte';
  import { clock, FPS } from '../lib/time';
  import { t, ui } from '../lib/ui.svelte';
  import SavePanel from './SavePanel.svelte';
  import { jobs } from './saving.svelte';
  import { Film } from './state.svelte';
  import Timeline from './Timeline.svelte';

  let { item, library, open, ready }: { item: AppItem; library: () => void; open: (id: string) => void; ready: (flush: () => Promise<void>) => void } = $props();

  let f = $state.raw<Film | null>(null), broken = $state(false), panel = $state(false), menu = $state(false), asking = $state(false), problem = $state('');
  let toast = $state.raw<{ item: AppItem; at: string } | null>(null), copied = $state(false), toasting = 0, video = $state<HTMLVideoElement>(), head = $state<HTMLElement>();
  let loaded = $state(false);

  const mac = app.info.platform === 'macos', cmd = (k: string, shift = false) => (mac ? `${shift ? '⇧' : ''}⌘${k}` : `Ctrl+${shift ? 'Shift+' : ''}${k}`);

  onMount(() => {
    void api.open(item.id).then((o) => {
      f = new Film(item, o.doc as unknown as FilmDoc);
      ready(() => f!.flush());
    }).catch(() => (broken = true));
    const leave = () => void f?.flush();
    addEventListener('blur', leave);
    addEventListener('pagehide', leave);
    return () => {
      removeEventListener('blur', leave);
      removeEventListener('pagehide', leave);
      clearTimeout(toasting);
      f?.stop();
      leave();
    };
  });
  $effect(() => {
    if (!f || !video) return;
    const film = f;
    film.player = video;
    // Only once: the time changes all the while it plays.
    untrack(() => film.go(film.t));
  });

  const tenths = (n: number) => {
    const d = Math.floor((n * 10) / FPS + 1e-6);
    return `${clock(Math.floor(d / 10))}${ui.lang === 'hu' ? ',' : '.'}${d % 10}`;
  };
  /** How long: `4.2 s`, or `1:05`. */
  const seconds = (n: number) => (n < 60 * FPS ? `${(Math.round((n * 10) / FPS) / 10).toLocaleString(ui.lang)} ${ui.lang === 'hu' ? 'mp' : 's'}` : clock(n / FPS));

  async function frame() {
    if (!f) return;
    problem = '';
    const at = f.t;
    try {
      toast = { item: await api.filmPicture(item.id, at), at: tenths(at) };
      copied = false;
      clearTimeout(toasting);
      toasting = window.setTimeout(() => (toast = null), 10_000);
    } catch (e) {
      console.error(e);
      problem = t('failed');
    }
  }
  async function copyFrame() {
    await api.copy(new Blob([await api.asset(toast!.item.id, 'base')], { type: 'image/png' }));
    copied = true;
  }
  async function remove() {
    f!.stop();
    video!.removeAttribute('src');
    video!.load();
    try {
      await api.trash(item.id);
      library();
    } catch (e) {
      console.error(e);
      asking = false;
      problem = t('failed');
      video!.src = api.film(item.id);
    }
  }

  function keydown(e: KeyboardEvent) {
    if (!f || broken) return;
    const target = e.target as HTMLElement, k = e.key.toLowerCase(), c = mac ? e.metaKey : e.ctrlKey;
    if (k === 'escape') {
      if (asking || menu || panel) asking = menu = panel = false;
      else f.clear();
      return;
    }
    if (target.closest('input:not([type=range]):not([type=checkbox])') || asking) return;
    const film = f;
    let act: (() => unknown) | undefined;
    if (c) {
      act = ({ z: () => (e.shiftKey ? film.redo() : film.undo()), y: () => film.redo(), s: () => { menu = false; panel = true; } } as Record<string, () => unknown>)[k];
    } else if (!e.altKey) {
      act = ({
        ' ': target.closest('button') ? undefined : () => film.toggle(),
        arrowleft: () => film.go(film.t - (e.shiftKey ? FPS : 1)),
        arrowright: () => film.go(film.t + (e.shiftKey ? FPS : 1)),
        home: () => film.go(film.ends[0]),
        end: () => film.go(film.ends[1] - 1),
        s: () => film.split(),
        k: () => frame(),
        i: () => film.mark('start'),
        o: () => film.mark('end'),
        delete: () => (film.sel ? film.remove() : film.back()),
        backspace: () => (film.sel ? film.remove() : film.back()),
        '+': () => film.zoomTo(film.zoom * 1.5),
        '-': () => film.zoomTo(film.zoom / 1.5),
        '0': () => film.zoomTo(1),
      } as Record<string, (() => unknown) | undefined>)[k];
      if (target.matches('input[type=range]') && k.startsWith('arrow')) act = undefined;
    }
    if (!act) return;
    e.preventDefault();
    act();
  }
  const middle = $derived.by(() => {
    const p = f?.sel ?? f?.cut;
    return f && p ? Math.max(0, Math.min(100, (((p[0] + p[1]) / 2 - f.view) / f.span) * 100)) : 50;
  });
  const running = $derived(jobs[item.id]?.state === 'run');
</script>

<svelte:window onkeydown={keydown} onpointerdown={(e) => !(e.target as HTMLElement).closest('.pop') && (menu = false)} />

<div class="cutter">
  <header bind:this={head}>
    <Logo />
    <button type="button" class="btn small home" onclick={library}><Icon name="grid" size={14} />{t('library')}</button>
    <h1 title={item.name}>{item.name}</h1>
    {#if problem}<span class="error" role="alert">{problem}</span>{/if}
    {#if f}<span class="muted state">{t(f.saved ? 'saved' : 'cutsKept')}</span>{/if}
    <button type="button" class="icon-btn" aria-label={t('undo')} title="{t('undo')} ({cmd('Z')})" disabled={!f?.past.length} onclick={() => f!.undo()}><Icon name="undo" /></button>
    <button type="button" class="icon-btn" aria-label={t('redo')} title="{t('redo')} ({cmd('Z', true)})" disabled={!f?.next.length} onclick={() => f!.redo()}><Icon name="redo" /></button>
    <span class="pop">
      <button type="button" class="icon-btn" aria-label={t('moreActions')} title={t('moreActions')} aria-expanded={menu} disabled={!f} onclick={() => { menu = !menu; panel = false; }}><Icon name="dots" /></button>
      {#if menu && f}
        <div class="menu">
          <button type="button" onclick={() => { menu = false; f!.restore(); }}><Icon name="again" /><span>{t('restore')}<small>{t('restoreHint')}</small></span></button>
          <button type="button" onclick={() => { menu = false; void api.filmOpen(item.id); }}><Icon name="folder" /><span>{t('openOriginal')}<small>{t('openOriginalHint', { len: clock(f.all / FPS) })}</small></span></button>
          <button type="button" class="danger" onclick={() => { menu = false; asking = true; }}><Icon name="trash" /><span>{t('deleteVideo')}<small>{t('deleteVideoHint')}</small></span></button>
        </div>
      {/if}
    </span>
    <span class="pop">
      <button type="button" class="btn primary" title={cmd('S')} aria-expanded={panel} disabled={!f} onclick={() => { panel = !panel; menu = false; }}><Icon name="save" />{running ? `${Math.floor(jobs[item.id].done * 100)}%` : t('save')}</button>
      {#if panel && f}<SavePanel {f} {seconds} close={() => (panel = false)} />{/if}
    </span>
  </header>

  <main>
    {#if broken}
      <p>{t('noVideo')}</p>
    {:else if f}
      <div class={['stage', !loaded && 'empty']} style="aspect-ratio: {item.w} / {item.h}; width: min(100cqw, {item.w}px, 100cqh * {item.w / item.h})">
        <!-- svelte-ignore a11y_media_has_caption, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <video bind:this={video} src={api.film(item.id)} preload="auto" playsinline disablepictureinpicture onloadeddata={() => (loaded = true)} onerror={() => video?.getAttribute('src') && (broken = true)} onclick={() => f!.toggle()}></video>
        {#if f.left}<div class="left"><span>{t('leftOut')}</span></div>{/if}
      </div>
    {/if}
    {#if toast}
      <div class="toast" role="status">
        <img src={api.thumb(toast.item)} alt="" />
        <b>{t('frameSaved')}</b><span class="muted">{t('frameSavedHint', { at: toast.at })}</span>
        <div><button type="button" class="btn" onclick={() => open(toast!.item.id)}><Icon name="edit" />{t('edit')}</button><button type="button" class="btn" onclick={copyFrame}><Icon name="copy" />{t(copied ? 'copied' : 'copy')}</button></div>
      </div>
    {/if}
    {#if asking}
      <div class="ask" role="alertdialog" aria-label={t('deleteVideo')}>
        <p>{t('askTrash', { name: item.name })}</p>
        <div><button type="button" class="btn" onclick={() => (asking = false)}>{t('cancel')}</button><button type="button" class="btn danger" onclick={remove}>{t('toTrash')}</button></div>
      </div>
    {/if}
  </main>

  {#if f && !broken}
    <section aria-label={t('cutter')}>
      <div class="tools">
        <button type="button" class="icon-btn" aria-label={t('frameBack')} title="{t('frameBack')} (←)" onclick={() => f!.go(f!.t - 1)}><Icon name="back" size={18} /></button>
        <button type="button" class="play" aria-label={t(f.playing ? 'stopPlaying' : 'play')} title="{t(f.playing ? 'stopPlaying' : 'play')} ({t('spaceKey')})" onclick={() => f!.toggle()}><Icon name={f.playing ? 'pause' : 'play'} size={20} /></button>
        <button type="button" class="icon-btn" aria-label={t('frameForth')} title="{t('frameForth')} (→)" onclick={() => f!.go(f!.t + 1)}><Icon name="forth" size={18} /></button>
        <span class="time"><b>{tenths(f.t)}</b><span class="muted">{t('finished')}: <strong>{clock(f.finished / FPS)}</strong>, {t('originally')}: {clock(f.all / FPS)}</span></span>
        <button type="button" class="btn" onclick={() => f!.split()}><Icon name="split" />{t('splitHere')}<kbd>S</kbd></button>
        <button type="button" class="btn" onclick={frame}><Icon name="camera" />{t('saveFrame')}<kbd>K</kbd></button>
        <hr />
        <button type="button" class="icon-btn" aria-label={t('zoomOut')} title="{t('zoomOut')} (−)" onclick={() => f!.zoomTo(f!.zoom / 1.5)}><Icon name="minus" size={18} /></button>
        <input type="range" min="0" max="100" aria-label={t('magnify')} value={f.most > 1 ? (Math.log(f.zoom) / Math.log(f.most)) * 100 : 0} oninput={(e) => f!.zoomTo(f!.most ** (Number(e.currentTarget.value) / 100))} />
        <button type="button" class="icon-btn" aria-label={t('zoomIn')} title="{t('zoomIn')} (+)" onclick={() => f!.zoomTo(f!.zoom * 1.5)}><Icon name="plus" size={18} /></button>
        <button type="button" class="btn whole" title="0" onclick={() => f!.zoomTo(1)}>{t('wholeVideo')}</button>
      </div>
      <Timeline {f} {seconds} />
      <div class="under">
        {#if f.sel}
          <div class="act" style="--at: {middle}%"><span>{t('selected')}: <b>{seconds(f.sel[1] - f.sel[0])}</b></span>
            <button type="button" class="btn primary" onclick={() => f!.remove()}><Icon name="trash" />{t('takeOut')}<kbd>Del</kbd></button>
            <button type="button" class="btn" onclick={() => f!.playPart(f!.sel!)}><Icon name="play" />{t('play')}</button>
            <button type="button" class="icon-btn" aria-label={t('clearSelection')} title="{t('clearSelection')} (Esc)" onclick={() => f!.clear()}><Icon name="x" /></button></div>
        {:else if f.cut}
          <div class="act" style="--at: {middle}%"><span>{t('takenOut')}: <b>{seconds(f.cut[1] - f.cut[0])}</b></span>
            <button type="button" class="btn primary" onclick={() => f!.back()}><Icon name="again" />{t('putBack')}<kbd>Del</kbd></button>
            <button type="button" class="btn" onclick={() => f!.playJoin(f!.cut!)}><Icon name="play" />{t('playJoin')}</button>
            <button type="button" class="icon-btn" aria-label={t('clearSelection')} title="{t('clearSelection')} (Esc)" onclick={() => f!.clear()}><Icon name="x" /></button></div>
        {:else}<p class="muted">{t('cutHint')}</p>{/if}
      </div>
    </section>
  {/if}
</div>

<style>
  .cutter {
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  header {
    position: relative;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 9px 16px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  .home {
    margin-left: 12px;
  }
  h1 {
    min-width: 0;
    flex: 1;
    margin: 0 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 600;
  }
  .state {
    margin-right: 8px;
    font-size: 13px;
    white-space: nowrap;
  }
  .icon-btn {
    width: 36px;
    height: 36px;
  }
  .icon-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .pop {
    position: relative;
    display: inline-flex;
  }
  .menu {
    position: absolute;
    right: 0;
    top: 44px;
    width: 330px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .menu button {
    display: flex;
    gap: 10px;
    width: 100%;
    padding: 9px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    text-align: left;
  }
  .menu button :global(svg) {
    flex: none;
    margin-top: 2px;
  }
  .menu button:hover {
    background: var(--surface-2);
  }
  .menu small {
    display: block;
    color: var(--muted);
    font-size: 12.5px;
  }
  .danger {
    color: var(--danger);
  }
  main {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
    background: var(--stage);
    container-type: size;
  }
  .stage {
    position: relative;
    flex: none;
    border-radius: 6px;
    background: #141414;
    box-shadow: var(--shadow);
    overflow: hidden;
  }
  .empty {
    background: transparent;
    box-shadow: none;
  }
  video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .left {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(20, 24, 28, 0.55);
    pointer-events: none;
  }
  .left span {
    padding: 8px 14px;
    border-radius: 9px;
    background: #141414;
    color: #ffffff;
    font-weight: 600;
  }
  .toast,
  .ask {
    position: absolute;
    right: 20px;
    bottom: 20px;
    width: 284px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .toast img {
    display: block;
    width: 100%;
    height: 120px;
    border-radius: 8px;
    background: var(--stage);
    object-fit: contain;
  }
  .toast b {
    display: block;
    margin: 9px 0 1px;
  }
  .toast div,
  .ask div {
    display: flex;
    gap: 6px;
    margin-top: 10px;
  }
  .toast .btn {
    flex: 1;
    padding: 0 8px;
  }
  .ask {
    inset: 0;
    width: 320px;
    height: max-content;
    margin: auto;
    padding: 18px;
    text-align: center;
  }
  .ask p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .ask div {
    justify-content: center;
  }
  section {
    padding: 10px 16px 14px;
    border-top: 1px solid var(--border);
    background: var(--surface);
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
  }
  .play {
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .play:hover {
    background: var(--accent-hover);
  }
  .time {
    margin: 0 auto 0 8px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .time b {
    display: inline-block;
    min-width: 58px;
    margin-right: 12px;
    font-size: 17px;
  }
  strong {
    color: var(--text);
  }
  kbd {
    padding: 0 5px;
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    font: inherit;
    font-size: 12px;
    font-weight: 400;
  }
  .primary kbd {
    border-color: rgba(255, 255, 255, 0.45);
  }
  hr {
    width: 1px;
    height: 24px;
    margin: 0 4px;
    border: 0;
    background: var(--border-strong);
  }
  input[type='range'] {
    width: 96px;
  }
  .whole {
    border-color: transparent;
    padding: 0 10px;
  }
  /* In a narrower window everything still fits into one row. */
  @media (max-width: 1120px) {
    .tools kbd {
      display: none;
    }
    input[type='range'] {
      width: 72px;
    }
  }
  .under {
    position: relative;
    min-height: 48px;
    margin-top: 8px;
  }
  .under p {
    margin: 0;
    padding: 12px 14px 0;
    font-size: 13px;
  }
  .act {
    position: absolute;
    top: 0;
    left: clamp(250px, var(--at), calc(100% - 250px));
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px 5px 14px;
    border: 1px solid var(--border-strong);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: 0 4px 14px rgba(20, 20, 20, 0.12);
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .act span {
    margin-right: 4px;
    font-variant-numeric: tabular-nums;
  }
</style>
