<script lang="ts">
  // How the finished video is saved, and how far it is.
  import { api } from '../lib/api';
  import { app, set, use } from '../lib/info.svelte';
  import Icon from '../lib/Icon.svelte';
  import { clock, FPS } from '../lib/time';
  import { t } from '../lib/ui.svelte';
  import { kept, length } from './cuts';
  import { jobs, save } from './saving.svelte';
  import type { Film } from './state.svelte';

  let { f, close, seconds }: { f: Film; close: () => void; seconds: (pictures: number) => string } = $props();

  const LONG = 30 * FPS, SMALL = 1280, SMALL_GIF = 640, MB = 1024 * 1024;
  // svelte-ignore state_referenced_locally
  let name = $state(f.item.name), only = $state(false), copied = $state(false);

  const film = $derived(f.item.film!), s = $derived(app.info.settings.film), job = $derived(jobs[f.item.id]);
  const percent = $derived(Math.floor((job?.done ?? 0) * 100));
  const chosen = $derived(f.sel ? kept(f.c.cuts, f.all, f.sel) : []);
  const keep = $derived(only && length(chosen) ? chosen : f.kept);
  const most = $derived(s.gif ? SMALL_GIF : SMALL), smaller = $derived(f.item.w > most);
  const small = $derived(s.small && smaller);
  const wide = $derived(small ? most : f.item.w), high = $derived(Math.round((f.item.h * wide) / f.item.w / 2) * 2);
  /** Of an MP4; a GIF depends too much on what is in it. */
  const megabytes = $derived((film.size * (length(keep) / film.pictures) * (small ? (wide / f.item.w) ** 1.5 : 1)) / MB);
  const put = (patch: Partial<typeof s>) => set({ film: { ...s, ...patch } });
  const size = (n: number) => (n < MB / 10 ? `${Math.max(1, Math.round(n / 1024))} kB` : `${n < 10 * MB ? (n / MB).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 }) : Math.round(n / MB)} MB`);

  const start = () => void save({ id: f.item.id, keep, gif: s.gif, small, sound: s.sound, name }, { draws: f.c.draws, w: f.item.w, h: f.item.h, unit: f.unit });
  async function folder(then?: () => void) {
    use(await api.filmFolder());
    then?.();
  }
  function finish() {
    delete jobs[f.item.id];
    close();
  }
  async function copy() {
    await api.filmCopy(f.item.id, true);
    copied = true;
  }
</script>

<section aria-label={t('saveVideo')}>
  {#if !job}
    <div class="two" role="group" aria-label={t('kind')}>
      <button type="button" aria-pressed={!s.gif} onclick={() => put({ gif: false })}>{t('mp4')}</button><button type="button" aria-pressed={s.gif} onclick={() => put({ gif: true })}>GIF</button>
    </div>
    <label class="name">{t('fileName')}<span><input bind:value={name} spellcheck="false" onkeydown={(e) => e.key === 'Enter' && start()} />{s.gif ? '.gif' : '.mp4'}</span></label>
    <div class="row"><span>{t('size')}<small>{wide} × {high}</small></span>
      <div class="two" role="group" aria-label={t('size')}>
        <button type="button" aria-pressed={!small} onclick={() => put({ small: false })}>{t('original')}</button><button type="button" aria-pressed={small} disabled={!smaller} onclick={() => put({ small: true })}>{t('smaller')}</button>
      </div></div>
    {#if film.sound && !s.gif}
      <div class="row"><span>{t('sound')}</span><button type="button" class="switch" role="switch" aria-label={t('sound')} aria-checked={s.sound} onclick={() => put({ sound: !s.sound })}><i></i></button></div>
    {/if}
    {#if s.gif}<p class="note">{length(keep) > LONG ? t('gifLong', { len: clock(length(keep) / FPS) }) : t('gifNote')}</p>{/if}
    {#if length(chosen)}<label class="only"><input type="checkbox" bind:checked={only} />{t('onlySelected', { len: seconds(length(chosen)) })}</label>{/if}
    <div class="row where"><span title={app.info.films}>{app.info.films.split(/[\\/]/).slice(-2).join(' / ')}</span><button type="button" class="link" onclick={() => folder()}>{t('otherFolder')}</button></div>
    <button type="button" class="btn primary go" onclick={start}>{s.gif ? t('save') : megabytes < 1 ? t('saveLittle') : t('saveAbout', { n: Math.round(megabytes) })}</button>
  {:else if job.state === 'run'}
    <b>{t('savingTo', { ext: job.gif ? '.gif' : '.mp4' })}</b>
    <div class="bar" role="progressbar" aria-label={t('save')} aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100"><i style="width: {percent}%"></i></div>
    <div class="row"><span class="muted">{job.left === null ? `${percent}%` : t('timeLeft', { p: percent, n: job.left })}</span><button type="button" class="btn" onclick={() => api.filmStop(f.item.id)}>{t('cancel')}</button></div>
    <p class="muted">{t('meanwhile')}</p>
  {:else if job.state === 'done'}
    <b><span class="ok"><Icon name="check" size={18} /></span>{t('savedFile')}</b>
    <span class="muted file">{job.file}, {size(job.size)}</span>
    <div class="buttons">
      <button type="button" class="btn" onclick={() => api.filmShow(f.item.id)}><Icon name="folder" />{t('itsFolder')}</button>
      <button type="button" class="btn" onclick={copy}><Icon name="copy" />{t(copied ? 'copied' : 'copy')}</button>
      <button type="button" class="btn" onclick={finish}>{t('done')}</button>
    </div>
  {:else}
    <div role="alert"><b class="error"><Icon name="warn" size={18} />{t('notSaved')}</b><p>{job.problem} {t('cutsStay')}</p></div>
    <div class="buttons">
      <button type="button" class="btn primary" onclick={start}><Icon name="again" />{t('tryAgain')}</button>
      <button type="button" class="btn" onclick={() => folder(() => delete jobs[f.item.id])}><Icon name="folder" />{t('otherFolder')}</button>
    </div>
  {/if}
</section>

<style>
  section {
    position: absolute;
    z-index: 10;
    right: 0;
    top: 44px;
    width: min(372px, calc(100vw - 32px));
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .two {
    display: flex;
    padding: 3px;
    border-radius: 10px;
    background: var(--surface-2);
  }
  .two button {
    flex: 1;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    white-space: nowrap;
  }
  .two button[aria-pressed='true'] {
    background: var(--surface);
    box-shadow: 0 1px 3px rgba(20, 20, 20, 0.16);
    font-weight: 600;
  }
  .two button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .name {
    color: var(--muted);
    font-size: 13px;
  }
  .name span {
    display: flex;
    align-items: center;
    margin-top: 4px;
    padding-right: 10px;
    border: 1px solid var(--border-strong);
    border-radius: 9px;
    background: var(--surface);
    color: var(--text);
    font-size: 14px;
  }
  .name input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: 9px;
    background: transparent;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 12.5px;
  }
  .switch {
    width: 42px;
    height: 24px;
    padding: 3px;
    border: 0;
    border-radius: 12px;
    background: var(--border-strong);
    display: flex;
  }
  .switch i {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #ffffff;
  }
  .switch[aria-checked='true'] {
    justify-content: flex-end;
    background: var(--accent);
  }
  p {
    margin: 0;
    font-size: 13px;
  }
  .note {
    padding: 10px 12px;
    border-radius: 9px;
    background: var(--surface-2);
  }
  .only {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .where {
    color: var(--muted);
    font-size: 13px;
  }
  .where span,
  .file {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .link {
    height: 28px;
    flex: none;
    padding: 0 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--accent-ink);
    font-weight: 600;
  }
  .link:hover {
    background: var(--surface-2);
  }
  .go {
    height: 42px;
  }
  b {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;
  }
  .ok {
    display: inline-flex;
    color: var(--logo-dot);
  }
  [role='alert'] p {
    margin-top: 10px;
    font-size: 14px;
  }
  .bar {
    height: 10px;
    border-radius: 5px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 5px;
    background: var(--logo-dot);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
