<script lang="ts">
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import { api, type Action, type AppSettings, type Extension } from '../lib/api';
  import { app, set, use } from '../lib/info.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import Hotkey from './Hotkey.svelte';

  const s = $derived(app.info.settings);
  const keys: [Action, Key][] = [['area', 'area'], ['window', 'window'], ['screen', 'screen'], ['again', 'again'], ['video', 'recordVideo'], ['bar', 'allInOne'], ['clipboard', 'clipboard']];
  const tokens: [string, Key][] = [['{date}', 'tokenDate'], ['{time}', 'tokenTime'], ['{app}', 'tokenApp'], ['{title}', 'tokenTitle'], ['{n}', 'tokenNumber']];
  const mac = app.info.platform === 'macos';

  let auto = $state(false), sample = $state(''), problem = $state(''), allowed = $state(app.info.allowed), pattern = $state<HTMLInputElement>();
  let update = $state<{ version: string } | null>(null), checked = $state<'' | 'checking' | 'latest' | 'updating'>(''), percent = $state<number | null>(null);
  let extension = $state<Extension | null>(null), steps = $state(false), copied = $state('');

  $effect(() => {
    void api.sampleName(s.pattern).then((n) => (sample = n));
  });
  onMount(() => {
    // Notes may have been installed since the start.
    void api.info().then(use);
    void api.autostart().then((v) => (auto = v));
    void api.extension().then((v) => (extension = v));
    void api.updatePending().then((v) => (update = v));
    const offs = [listen<{ version: string } | null>('update', (e) => (update = e.payload)), listen<number | null>('update-progress', (e) => (percent = e.payload))];
    // The user allows it in the system's settings: here it shows by itself.
    const timer = mac ? window.setInterval(async () => (allowed = await api.allowed()), 2000) : 0;
    return () => {
      clearInterval(timer);
      offs.forEach((o) => void o.then((f) => f()));
    };
  });

  async function act(f: () => Promise<unknown>) {
    problem = '';
    try {
      await f();
    } catch (e) {
      console.error(e);
      problem = typeof e === 'string' ? e : t('failed');
    }
  }
  const put = (patch: Partial<AppSettings>) => act(() => set(patch));
  function token(v: string) {
    const i = pattern!, at = i.selectionStart ?? i.value.length;
    i.value = i.value.slice(0, at) + v + i.value.slice(i.selectionEnd ?? at);
    i.focus();
    i.selectionStart = i.selectionEnd = at + v.length;
    void put({ pattern: i.value });
  }
  async function installExtension() {
    await act(async () => (extension = await api.extensionUnpack()));
    steps = !problem;
  }
  const copy = (text: string) => act(async () => {
    await api.copyText(text);
    copied = text;
  });
  async function check() {
    checked = 'checking';
    await act(async () => (update = await api.updateCheck()));
    checked = update || problem ? '' : 'latest';
  }
  async function install() {
    checked = 'updating';
    await act(api.updateInstall);
    checked = '';
  }
</script>

{#snippet choice(name: Key, value: string, options: [string, string][], change: (v: string) => void, hint?: string)}
  <label class="row"><span class="what">{t(name)}{#if hint}<small>{hint}</small>{/if}</span>
    <select class="input" {value} onchange={(e) => change(e.currentTarget.value)}>{#each options as [v, text] (v)}<option value={v}>{text}</option>{/each}</select></label>
{/snippet}
{#snippet tick(name: Key, on: boolean, change: (v: boolean) => void, hint?: Key)}
  <label class="row"><span class="what">{t(name)}{#if hint}<small>{t(hint)}</small>{/if}</span><input type="checkbox" checked={on} onchange={(e) => change(e.currentTarget.checked)} /></label>
{/snippet}

{#snippet copyable(text: string)}
  <span class="copyable"><code>{text}</code><button type="button" class="btn small" onclick={() => copy(text)}>{t(copied === text ? 'copied' : 'copy')}</button></span>
{/snippet}

<div class="settings">
  <h1>{t('settings')}</h1>
  {#if problem}<p class="error" role="alert">{problem}</p>{/if}

  {#if mac}
    <h2>{t('permission')}</h2>
    <section class={{ missing: !allowed }}>
      <div class="row">
        <span class="what"><b>{t(allowed ? 'permissionOk' : 'permissionMissing')}</b>{#if !allowed}<small>{t('permissionHint')}</small>{/if}</span>
        {#if !allowed}
          <span class="buttons"><button type="button" class="btn primary" onclick={() => act(api.permissionSettings)}>{t('openSettings')}</button><button type="button" class="btn" onclick={() => api.restart()}>{t('restart')}</button></span>
        {/if}
      </div>
      <div class="row"><span class="what"><small>{t('repairHint')}</small></span><button type="button" class="btn" onclick={() => act(api.permissionRepair)}>{t('repair')}</button></div>
    </section>
  {/if}

  <h2>{t('shortcuts')}</h2>
  <p class="muted">{t('shortcutsHint')}</p>
  <section>
    {#each keys as [id, name] (id)}
      <div class="row"><span class="what">{t(name)}{#if id === 'bar'}<small>{t('allInOneHint')}</small>{/if}</span>
        <Hotkey label={t(name)} value={s.hotkeys[id]} taken={app.info.taken.includes(id)} change={(c) => put({ hotkeys: { ...s.hotkeys, [id]: c } })} /></div>
    {/each}
  </section>

  <h2>{t('afterCapture')}</h2>
  <section>
    {@render choice('afterCapture', s.after, [['preview', t('afterPreview')], ['editor', t('afterEditor')], ['copy', t('afterCopy')]], (after) => put({ after: after as AppSettings['after'] }))}
    {@render tick('alsoCopy', s.also_copy, (also_copy) => put({ also_copy }))}
    {@render tick('quick', s.quick, (quick) => put({ quick }), 'quickHint')}
    {#if app.info.notes}
      {@render tick('leaveNotes', s.leave_notes, (leave_notes) => put({ leave_notes }), 'leaveNotesHint')}
    {:else}
      <div class="row"><span class="what off">{t('leaveNotes')}<small>{t('leaveNotesNone')} <button type="button" class="link" onclick={() => act(api.notesPage)}>{t('whatIsNotes')}</button></small></span>
        <input type="checkbox" checked={false} disabled aria-label={t('leaveNotes')} /></div>
    {/if}
    {@render choice('delay', String(s.delay), [...new Set([3, 5, 10, s.delay])].sort((a, b) => a - b).map((n) => [String(n), t('seconds', { n })]), (n) => put({ delay: Number(n) }))}
  </section>

  <h2>{t('saving')}</h2>
  <section>
    <div class="row"><span class="what">{t('folder')}<small class="path">{app.info.folder}</small></span>
      <span class="buttons"><button type="button" class="btn" onclick={() => act(async () => use(await api.chooseFolder()))}>{t('changeFolder')}</button><button type="button" class="btn" onclick={() => act(api.openFolder)}>{t('openFolder')}</button></span></div>
    <div class="row"><span class="what">{t('videoFolder')}<small class="path">{app.info.films}</small></span>
      <button type="button" class="btn" onclick={() => act(async () => use(await api.filmFolder()))}>{t('changeFolder')}</button></div>
    {@render choice('format', s.format, [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['pdf', 'PDF']], (format) => put({ format: format as AppSettings['format'] }))}
    {@render tick('pdfNotes', s.pdf_notes, (pdf_notes) => put({ pdf_notes }))}
    <div class="row name"><label class="what" for="pattern">{t('filename')}<small>{t('sample')}: {sample}</small></label>
      <span class="pattern"><input id="pattern" class="input" bind:this={pattern} value={s.pattern} onchange={(e) => put({ pattern: e.currentTarget.value })} />
        <span class="tokens"><small>{t('filenameHint')}</small>{#each tokens as [v, name] (v)}<button type="button" class="btn small" onclick={() => token(v)}>{t(name)}</button>{/each}</span></span></div>
  </section>

  {#if extension}
    <h2>{t('extension')}</h2>
    <section class="extension">
      <div class="row"><span class="what">{t('extensionHint')}{#if extension.ready}<small>{t('extensionReady')}</small>{/if}</span>
        {#if !extension.ready}<button type="button" class="btn primary" onclick={installExtension}>{t('extensionInstall')}</button>
        {:else if !steps}<button type="button" class="btn" onclick={installExtension}>{t('extensionSteps')}</button>{/if}</div>
      {#if steps}
        <ol>
          <li>{t('extensionOpen')}{@render copyable('chrome://extensions')}</li>
          <li>{t('extensionMode')}</li>
          <li>{t('extensionLoad')}{@render copyable(extension.folder)}<small>{t(mac ? 'extensionPasteMac' : 'extensionPaste')} <button type="button" class="link" onclick={() => act(api.extensionShow)}>{t('showFile')}</button></small></li>
        </ol>
        <p>{t('extensionDone')}</p>
      {/if}
    </section>
  {/if}

  <h2>{t('behaviour')}</h2>
  <section>
    {@render tick('edgeTab', s.tab.visible, (visible) => put({ tab: { ...s.tab, visible } }), 'edgeTabHint')}
    {@render tick('autostart', auto, (on) => act(async () => (auto = await api.setAutostart(on))))}
    {@render choice('theme', s.theme, [['system', t('system')], ['light', t('light')], ['dark', t('dark')]], (theme) => put({ theme: theme as AppSettings['theme'] }))}
    {@render choice('language', s.language, [['system', t('system')], ['hu', 'Magyar'], ['en', 'English']], (language) => put({ language: language as AppSettings['language'] }))}
  </section>

  <h2>{t('about')}</h2>
  <section>
    <div class="row"><span class="what">Perecix Capture, {t('version')} {app.info.version}<small>{t('license')}</small></span>
      <span class="buttons">
        {#if update}<span>{t('updateReady', { v: update.version })}</span><button type="button" class="btn primary" disabled={checked === 'updating'} onclick={install}>{checked === 'updating' ? `${t('updating')} ${percent === null ? '' : `${percent}%`}` : t('updateNow')}</button>
        {:else}{#if checked === 'latest'}<span class="muted" role="status">{t('upToDate')}</span>{/if}<button type="button" class="btn" disabled={checked === 'checking'} onclick={check}>{checked === 'checking' ? t('checking') : t('checkUpdate')}</button>{/if}
        <button type="button" class="btn" onclick={() => api.quit()}>{t('quit')}</button>
      </span></div>
  </section>
</div>

<style>
  .settings {
    max-width: 720px;
  }
  h1 {
    margin: 4px 0 18px;
    font-size: 20px;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 14px;
  }
  h2 + .muted {
    margin: -3px 0 8px;
    font-size: 13px;
  }
  section {
    margin-bottom: 22px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
  }
  .missing {
    border-color: var(--accent-line);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    min-height: 58px;
    padding: 10px 16px;
  }
  .row + .row {
    border-top: 1px solid var(--border);
  }
  .what {
    flex: 1 1 220px;
    min-width: 0;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 12.5px;
    overflow-wrap: anywhere;
  }
  .off {
    color: var(--muted);
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-ink);
    font-size: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  ol {
    margin: 0;
    padding: 14px 16px 4px 38px;
    border-top: 1px solid var(--border);
  }
  li {
    padding: 0 0 12px 4px;
  }
  .extension p {
    margin: 0;
    padding: 0 16px 14px;
  }
  .copyable {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 6px 0;
  }
  code {
    min-width: 0;
    padding: 5px 9px;
    border-radius: 7px;
    background: var(--surface-2);
    font-size: 12.5px;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  select.input {
    min-width: 200px;
  }
  .pattern {
    flex: 1 1 330px;
  }
  .pattern .input {
    width: 100%;
  }
  .tokens {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    margin-top: 7px;
  }
</style>
