<script lang="ts">
  // A recorded video: parts can be taken out of it and put back, it can be drawn on, and what is left is saved as MP4 or
  // GIF. The recording itself is never changed.
  import { onMount, untrack } from 'svelte';
  import { moveShape, readDoc } from '../editor/doc';
  import { blobOf, thumbnail } from '../editor/export';
  import Panel from '../editor/Panel.svelte';
  import { renderSaved, type Assets } from '../editor/render';
  import Stage from '../editor/Stage.svelte';
  import { toAsset } from '../editor/state.svelte';
  import Tools from '../editor/Tools.svelte';
  import { api, type AppItem, type FilmDoc } from '../lib/api';
  import { load } from '../lib/app-host';
  import { app } from '../lib/info.svelte';
  import Icon from '../lib/Icon.svelte';
  import type { Key } from '../lib/messages';
  import Logo from '../lib/Logo.svelte';
  import { clock, FPS } from '../lib/time';
  import { t, ui } from '../lib/ui.svelte';
  import { kept, length } from './cuts';
  import { lasting } from './draws';
  import { EASES, trailOf } from './motion';
  import { TOOLS } from './pen.svelte';
  import SavePanel from './SavePanel.svelte';
  import { jobs } from './saving.svelte';
  import { Film } from './state.svelte';
  import Strips from './Strips.svelte';
  import Timeline from './Timeline.svelte';

  let { item, library, open, ready }: { item: AppItem; library: () => void; open: (id: string) => void; ready: (flush: () => Promise<void>) => void } = $props();

  let f = $state.raw<Film | null>(null), broken = $state(false), panel = $state(false), menu = $state(false), asking = $state(false), problem = $state('');
  let toast = $state.raw<{ item: AppItem; at: string } | null>(null), copied = $state(false), toasting = 0, video = $state<HTMLVideoElement>(), head = $state<HTMLElement>();
  /** The place of the player: as large as fits, but not larger than the recording. */
  const size = $derived(`aspect-ratio: ${item.w} / ${item.h}; width: min(100cqw, ${item.w}px, 100cqh * ${item.w / item.h})`);
  let loaded = $state(false), stage = $state<Stage>();
  const pen = $derived(f?.pen), drawn = $derived(pen?.drawn ?? null);
  /** The way of the selected drawing, if it moves. */
  const way = $derived.by(() => {
    const trail = f && pen!.on && !f.playing && drawn && trailOf(drawn, 14 * f.unit), at = pen?.keys?.findIndex((k) => k.t === f!.t) ?? -1;
    return trail ? { lines: trail.lines, stops: trail.stops.map(({ p, n }) => ({ p, name: n.map((i) => i + 1).join(', '), on: n.includes(at) })) } : null;
  });
  /** What to do after the first point. */
  const tip = $derived(pen?.on && !f!.playing && pen.keys?.length === 1 ? t(Math.abs(pen.keys[0].t - f!.t) < 3 ? 'motionFirst' : 'motionSecond') : '');
  const easeNames = { soft: 'easeSoft', even: 'easeEven', jump: 'easeJump' } as const;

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
  // What is drawn lies on a copy of the picture that the player shows, so it is taken anew with every picture.
  $effect(() => {
    if (!pen || !video) return;
    const p = pen, v = video, look = () => p.see(v);
    let id = 0;
    const next = () => (id = v.requestVideoFrameCallback(() => { look(); next(); }));
    next();
    v.addEventListener('seeked', look);
    v.addEventListener('loadeddata', look);
    return () => {
      v.cancelVideoFrameCallback(id);
      v.removeEventListener('seeked', look);
      v.removeEventListener('loadeddata', look);
    };
  });
  $effect(() => {
    if (pen?.needed && video) untrack(() => pen!.see(video!));
  });
  $effect(() => {
    if (!f) return;
    f.c;
    f.t;
    untrack(() => pen!.follow());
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
      const shapes = f.pen.doc!.shapes;
      let made = await api.filmPicture(item.id, at);
      if (shapes.length) {
        // They stay drawings there too: they can be changed in the picture editor.
        const { doc, assets } = await picture(made.id), next = { ...doc, shapes, unit: f.unit };
        await api.part(made.id, 'thumb.png', await thumbnail(next, assets));
        made = await api.store(made.id, next, [doc.base.asset], [made.w, made.h]);
      }
      toast = { item: made, at: tenths(at) };
      copied = false;
      clearTimeout(toasting);
      toasting = window.setTimeout(() => (toast = null), 10_000);
    } catch (e) {
      console.error(e);
      problem = t('failed');
    }
  }
  async function picture(id: string) {
    const o = await load(id), assets: Assets = new Map();
    for (const [name, blob] of o.assets) assets.set(name, await toAsset(blob));
    return { doc: readDoc(o.doc)!, assets };
  }
  async function copyFrame() {
    const { doc, assets } = await picture(toast!.item.id);
    await api.copy(await blobOf(renderSaved(doc, assets), 'image/png'));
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

  /** `false`: it is not about a drawing. */
  function penKey(k: string, c: boolean, e: KeyboardEvent, target: HTMLElement): boolean {
    const p = pen!, s = p.shape;
    if (c) {
      if (k === 'v' && p.on) void api.pasted().then((q) => p.paste(q.text ?? undefined));
      else if (s && k === 'c') p.copyShape();
      else if (s && k === 'd') p.duplicate();
      else return false;
      return true;
    }
    if (k === 'd' && !e.altKey) p.on ? p.end() : p.begin();
    else if (!s || f!.sel || f!.cut) return false;
    // While a section is picked it does nothing: only a point or the whole drawing can be removed.
    else if (k === 'delete' || k === 'backspace') p.key >= 0 ? p.removeKey() : p.section >= 0 || p.remove();
    else if (k === 'm' && !e.altKey) p.keys ? p.stopMoving() : p.startMoving();
    else if (k === 'p' && !e.altKey) p.addKey();
    else if (k === 'enter' && (s.k === 'text' || s.k === 'bubble') && !target.closest('button')) void stage?.write(s.id);
    else if (k.startsWith('arrow') && target.tagName !== 'INPUT') {
      const n = (e.shiftKey ? 10 : 1) * p.doc!.unit, d = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] }[k]!;
      p.reshape(s.id, (q) => moveShape(q, d[0], d[1]), 'nudge');
    } else return false;
    return true;
  }
  function keydown(e: KeyboardEvent) {
    if (!f || broken) return;
    const target = e.target as HTMLElement, k = e.key.toLowerCase(), c = mac ? e.metaKey : e.ctrlKey;
    if (k === 'escape') {
      if (asking || menu || panel) asking = menu = panel = false;
      else if (f.sel || f.cut) f.clear();
      else if (f.pen.writing) f.pen.stopWriting();
      else if (f.pen.marked) f.pen.unmark();
      else if (f.pen.sel) f.pen.sel = null;
      else if (f.pen.tool !== 'cursor') f.pen.pick('cursor');
      else f.pen.end();
      return;
    }
    if (target.closest('input:not([type=range]):not([type=checkbox]), textarea') || asking) return;
    if (penKey(k, c, e, target)) return e.preventDefault();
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
    const keys = pen?.keys, i = pen?.key ?? -1, s = pen?.section ?? -1;
    const p = f?.sel ?? f?.cut ?? (keys && i >= 0 ? [keys[i].t, keys[i].t] : keys && s >= 0 ? [keys[s].t, keys[s + 1].t] : drawn?.at);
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

  <div class="body">
    {#if pen?.on && !broken}<Tools ed={pen} groups={TOOLS} />{/if}
    <main>
      {#if broken}
        <p>{t('noVideo')}</p>
      {:else if f}
        <div class={['stage', !loaded && 'empty']} style={size}>
          <!-- svelte-ignore a11y_media_has_caption, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
          <video bind:this={video} src={api.film(item.id)} preload="auto" playsinline disablepictureinpicture onloadeddata={() => (loaded = true)} onerror={() => video?.getAttribute('src') && (broken = true)} onclick={() => f!.toggle()}></video>
        </div>
        {#if f.pen.on || f.c.draws.length}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class={['over', f.pen.on && 'draws', !(f.pen.needed && f.pen.ready) && 'away']} onpointerdowncapture={() => { if (f!.playing) f!.go(f!.t); f!.clear(); }}>
            <Stage bind:this={stage} ed={f.pen} film playing={f.playing} {way} />
          </div>
        {/if}
        {#if tip}<p class="tip" role="status">{tip}</p>{/if}
        {#if f.left}<div class="left"><div style={size}><span>{t('leftOut')}</span></div></div>{/if}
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
    {#if pen?.on && !broken}<Panel ed={pen} {stage} />{/if}
  </div>

  {#if f && !broken}
    <section aria-label={t('cutter')}>
      <div class="tools">
        <button type="button" class="icon-btn" aria-label={t('frameBack')} title="{t('frameBack')} (←)" onclick={() => f!.go(f!.t - 1)}><Icon name="back" size={18} /></button>
        <button type="button" class="play" aria-label={t(f.playing ? 'stopPlaying' : 'play')} title="{t(f.playing ? 'stopPlaying' : 'play')} ({t('spaceKey')})" onclick={() => f!.toggle()}><Icon name={f.playing ? 'pause' : 'play'} size={20} /></button>
        <button type="button" class="icon-btn" aria-label={t('frameForth')} title="{t('frameForth')} (→)" onclick={() => f!.go(f!.t + 1)}><Icon name="forth" size={18} /></button>
        <span class="time"><b>{tenths(f.t)}</b><span class="muted">{t('finished')}: <strong>{clock(f.finished / FPS)}</strong>, {t('originally')}: {clock(f.all / FPS)}</span></span>
        <button type="button" class="btn" onclick={() => f!.split()}><Icon name="split" />{t('splitHere')}<kbd>S</kbd></button>
        <button type="button" class="btn" onclick={frame}><Icon name="camera" />{t('saveFrame')}<kbd>K</kbd></button>
        <button type="button" class="btn draw" aria-pressed={f.pen.on} onclick={() => (f!.pen.on ? f!.pen.end() : f!.pen.begin())}><Icon name="edit" />{t('drawOn')}<kbd>D</kbd></button>
        <hr />
        <button type="button" class="icon-btn" aria-label={t('zoomOut')} title="{t('zoomOut')} (−)" onclick={() => f!.zoomTo(f!.zoom / 1.5)}><Icon name="minus" size={18} /></button>
        <input type="range" min="0" max="100" aria-label={t('magnify')} value={f.most > 1 ? (Math.log(f.zoom) / Math.log(f.most)) * 100 : 0} oninput={(e) => f!.zoomTo(f!.most ** (Number(e.currentTarget.value) / 100))} />
        <button type="button" class="icon-btn" aria-label={t('zoomIn')} title="{t('zoomIn')} (+)" onclick={() => f!.zoomTo(f!.zoom * 1.5)}><Icon name="plus" size={18} /></button>
        <button type="button" class="btn whole" title="0" onclick={() => f!.zoomTo(1)}>{t('wholeVideo')}</button>
      </div>
      <Timeline {f} {seconds} />
      {#if f.c.draws.length}<Strips {f} />{/if}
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
        {:else if pen!.key >= 0}
          {const i = $derived(pen!.key)}
          <div class="act" style="--at: {middle}%"><span><b>{t('keyName', { n: i + 1 })}</b>, {tenths(f.t)}</span>
            <button type="button" class="icon-btn" aria-label={t('keyBefore')} title={t('keyBefore')} disabled={!i} onclick={() => f!.pen.toKey(f!.pen.sel!, i - 1)}><Icon name="back" size={18} /></button>
            <button type="button" class="icon-btn" aria-label={t('keyAfter')} title={t('keyAfter')} disabled={i >= pen!.keys!.length - 1} onclick={() => f!.pen.toKey(f!.pen.sel!, i + 1)}><Icon name="forth" size={18} /></button>
            <button type="button" class="btn" onclick={() => f!.pen.removeKey()}><Icon name="trash" />{t('keyRemove')}<kbd>Del</kbd></button>
            <button type="button" class="icon-btn" aria-label={t('clearSelection')} title="{t('clearSelection')} (Esc)" onclick={() => f!.pen.unmark()}><Icon name="x" /></button></div>
        {:else if pen!.section >= 0}
          {const i = $derived(pen!.section)}
          {const [from, to] = $derived([pen!.keys![i], pen!.keys![i + 1]])}
          <div class="act wide" style="--at: {middle}%"><span><b>{t('sectionName', { a: i + 1, b: i + 2 })}</b>, {seconds(to.t - from.t)}</span>
            {#if pen!.stands}<span class="muted">{t('standsHint')}</span>
            {:else}
              <div class="two" role="group" aria-label={t('easeKind')}>{#each EASES as e (e)}<button type="button" aria-pressed={from.ease === e} onclick={() => f!.pen.setEase(e)}>{t(easeNames[e])}</button>{/each}</div>
            {/if}
            <button type="button" class="btn" onclick={() => f!.playPart([from.t, to.t + 1])}><Icon name="play" />{t('play')}</button>
            <button type="button" class="icon-btn" aria-label={t('clearSelection')} title="{t('clearSelection')} (Esc)" onclick={() => f!.pen.unmark()}><Icon name="x" /></button></div>
        {:else if drawn}
          <div class="act wide" style="--at: {middle}%"><span>{t(drawn.s.k as Key)}: <b>{seconds(length(kept(f.c.cuts, f.all, drawn.at)))}</b></span>
            {#if drawn.keys}
              <button type="button" class="btn primary" onclick={() => f!.pen.addKey()}>{t('keyAdd')}<kbd>P</kbd></button>
              <button type="button" class="btn" onclick={() => f!.pen.stopMoving()}>{t('motionOff')}<kbd>M</kbd></button>
            {:else}<button type="button" class="btn primary" title={t('motionHint')} onclick={() => f!.pen.startMoving()}><Icon name="motion" />{t('motion')}<kbd>M</kbd></button>{/if}
            {#if drawn.at[0] > 0 || drawn.at[1] < f.all}<button type="button" class="btn" onclick={() => f!.keep({ ...f!.c, draws: lasting(f!.c.draws, drawn.s.id, [0, f!.all]) })}>{t('allAlong')}</button>{/if}
            <button type="button" class="btn" onclick={() => f!.pen.remove()}><Icon name="trash" />{t('remove')}<kbd>Del</kbd></button>
            <button type="button" class="icon-btn" aria-label={t('clearSelection')} title="{t('clearSelection')} (Esc)" onclick={() => (f!.pen.sel = null)}><Icon name="x" /></button></div>
        {:else}<p class="muted">{t(!f.pen.on ? 'cutHint' : f.pen.tool === 'cover' ? 'coverAllAlong' : 'drawHint')}</p>{/if}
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
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  main {
    position: relative;
    flex: 1;
    min-width: 0;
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
  .over,
  .left {
    position: absolute;
    inset: 0;
    display: flex;
    pointer-events: none;
  }
  .draws {
    pointer-events: auto;
  }
  .away {
    visibility: hidden;
  }
  /* As the player under it. */
  .left {
    align-items: center;
    justify-content: center;
  }
  .left div {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 6px;
    background: rgba(20, 24, 28, 0.55);
  }
  .left span {
    padding: 8px 14px;
    border-radius: 9px;
    background: #141414;
    color: #ffffff;
    font-weight: 600;
  }
  .tip {
    position: absolute;
    left: 50%;
    bottom: 12px;
    max-width: calc(100% - 24px);
    margin: 0;
    padding: 8px 14px;
    border-radius: 10px;
    background: #141414;
    color: #ffffff;
    font-size: 13.5px;
    font-weight: 600;
    text-align: center;
    box-shadow: var(--shadow);
    transform: translateX(-50%);
    pointer-events: none;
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
  .draw[aria-pressed='true'] {
    border-color: var(--accent-line);
    background: var(--accent-soft);
    color: var(--accent-ink);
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
    /* The two buttons beside it do the same. */
    input[type='range'] {
      display: none;
    }
  }
  @media (max-width: 960px) {
    .time span {
      display: none;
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
  .act.wide {
    left: clamp(330px, var(--at), calc(100% - 330px));
  }
  .two {
    display: flex;
    padding: 3px;
    border-radius: 10px;
    background: var(--surface-2);
  }
  .two button {
    height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: 7px;
    background: transparent;
  }
  .two button[aria-pressed='true'] {
    background: var(--surface);
    box-shadow: 0 1px 3px rgba(20, 20, 20, 0.16);
    font-weight: 600;
  }
  .act span {
    margin-right: 4px;
    font-variant-numeric: tabular-nums;
  }
</style>
