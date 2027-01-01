<script lang="ts">
  import AboutCard from 'perecix-common/AboutCard.svelte';
  import MessageBar from 'perecix-common/MessageBar.svelte';
  import SettingsBlock from 'perecix-common/SettingsBlock.svelte';
  import SettingsCard from 'perecix-common/SettingsCard.svelte';
  import SettingsPage from 'perecix-common/SettingsPage.svelte';
  import SettingsRow from 'perecix-common/SettingsRow.svelte';
  import { onMount } from 'svelte';
  import { api, type Action, type AppSettings, type Extension } from '../lib/api';
  import { app, keyLabel, set, use } from '../lib/info.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';
  import Hotkey from './Hotkey.svelte';

  // found: looking for an update found one; the window itself offers it.
  let { found }: { found: (update: { version: string }) => void } = $props();

  const s = $derived(app.info.settings);
  const keys: [Action, Key, Key?][] = [['area', 'screenshot', 'screenshotHint'], ['again', 'again'], ['video', 'recordVideo'], ['bar', 'allInOne', 'allInOneHint'], ['clipboard', 'clipboard']];
  const only: typeof keys = [['window', 'onlyWindow', 'onlyWindowHint'], ['screen', 'onlyScreen']];
  const tokens: [string, Key][] = [['{date}', 'tokenDate'], ['{time}', 'tokenTime'], ['{app}', 'tokenApp'], ['{title}', 'tokenTitle'], ['{n}', 'tokenNumber']];
  const mac = app.info.platform === 'macos';

  let auto = $state(false), sample = $state(''), problem = $state(''), allowed = $state(app.info.allowed), pattern = $state<HTMLInputElement>();
  let checking = $state(false), result = $state('');
  let extension = $state<Extension | null>(null), steps = $state(false), copied = $state('');

  $effect(() => {
    void api.sampleName(s.pattern).then((n) => (sample = n));
  });
  onMount(() => {
    // Notes may have been installed since the start.
    void api.info().then(use);
    void api.autostart().then((v) => (auto = v));
    void api.extension().then((v) => (extension = v));
    // The user allows it in the system's settings: here it shows by itself.
    const timer = mac ? window.setInterval(async () => (allowed = await api.allowed()), 2000) : 0;
    return () => clearInterval(timer);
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
    checking = true;
    result = '';
    await act(async () => {
      const v = await api.updateCheck();
      if (v) found(v);
      result = v ? t('updateReady', { v: v.version }) : t('upToDate');
    });
    checking = false;
  }
</script>

{#snippet choice(name: Key, value: string, options: [string, string][], change: (v: string) => void)}
  <SettingsRow text={t(name)}><select class="input" {value} onchange={(e) => change(e.currentTarget.value)}>{#each options as [v, text] (v)}<option value={v}>{text}</option>{/each}</select></SettingsRow>
{/snippet}
{#snippet tick(name: Key, on: boolean, change: (v: boolean) => void, hint?: Key)}
  <SettingsRow text={t(name)} hint={hint && t(hint)}><input type="checkbox" checked={on} onchange={(e) => change(e.currentTarget.checked)} /></SettingsRow>
{/snippet}
{#snippet shortcut(id: Action, name: Key, hint?: Key)}
  <SettingsRow text={t(name)} hint={[hint && t(hint), id === 'area' && app.info.spare && t('spareHint', { key: keyLabel(app.info.spare) })].filter(Boolean).join(' ')} buttons>
    <Hotkey label={t(name)} value={s.hotkeys[id]} taken={app.info.taken.includes(id)} change={(c) => put({ hotkeys: { ...s.hotkeys, [id]: c } })} />
  </SettingsRow>
{/snippet}
{#snippet copyable(text: string)}
  <span class="copyable"><code>{text}</code><button type="button" class="btn small" onclick={() => copy(text)}>{t(copied === text ? 'copied' : 'copy')}</button></span>
{/snippet}
{#snippet noNotes()}{t('leaveNotesNone')} <button type="button" class="link" onclick={() => act(api.notesPage)}>{t('whatIsNotes')}</button>{/snippet}

<SettingsPage title={t('settings')}>
  {#if problem}<div class="problem"><MessageBar kind="bad">{problem}</MessageBar></div>{/if}

  {#if mac}
    <SettingsCard title={t('permission')} attention={!allowed}>
      <SettingsRow text={t(allowed ? 'permissionOk' : 'permissionMissing')} hint={allowed ? '' : t('permissionHint')} buttons>
        {#if !allowed}
          <button type="button" class="btn primary" onclick={() => act(api.permissionSettings)}>{t('openSettings')}</button>
          <button type="button" class="btn" onclick={() => api.restart()}>{t('restart')}</button>
        {/if}
      </SettingsRow>
      <SettingsRow text="" hint={t('repairHint')} buttons><button type="button" class="btn" onclick={() => act(api.permissionRepair)}>{t('repair')}</button></SettingsRow>
    </SettingsCard>
  {/if}

  <SettingsCard title={t('shortcuts')} hint={t('shortcutsHint')}>
    {#each keys as [id, name, hint] (id)}{@render shortcut(id, name, hint)}{/each}
  </SettingsCard>
  <SettingsCard title={t('onlyKeys')} hint={t('onlyKeysHint')}>
    {#each only as [id, name, hint] (id)}{@render shortcut(id, name, hint)}{/each}
  </SettingsCard>

  <SettingsCard title={t('afterCapture')}>
    {@render choice('afterCapture', s.after, [['preview', t('afterPreview')], ['editor', t('afterEditor')], ['copy', t('afterCopy')]], (after) => put({ after: after as AppSettings['after'] }))}
    {@render tick('alsoCopy', s.also_copy, (also_copy) => put({ also_copy }))}
    {@render tick('quick', s.quick, (quick) => put({ quick }), 'quickHint')}
    {#if app.info.notes}
      {@render tick('leaveNotes', s.leave_notes, (leave_notes) => put({ leave_notes }), 'leaveNotesHint')}
    {:else}
      <SettingsRow text={t('leaveNotes')} hint={noNotes} buttons off><input type="checkbox" checked={false} disabled aria-label={t('leaveNotes')} /></SettingsRow>
    {/if}
    {@render choice('delay', String(s.delay), [...new Set([3, 5, 10, s.delay])].sort((a, b) => a - b).map((n) => [String(n), t('seconds', { n })]), (n) => put({ delay: Number(n) }))}
  </SettingsCard>

  <SettingsCard title={t('saving')}>
    <SettingsRow text={t('folder')} hint={app.info.folder} buttons>
      <button type="button" class="btn" onclick={() => act(async () => use(await api.chooseFolder()))}>{t('changeFolder')}</button>
      <button type="button" class="btn" onclick={() => act(api.openFolder)}>{t('openFolder')}</button>
    </SettingsRow>
    <SettingsRow text={t('videoFolder')} hint={app.info.films} buttons><button type="button" class="btn" onclick={() => act(async () => use(await api.filmFolder()))}>{t('changeFolder')}</button></SettingsRow>
    {@render choice('format', s.format, [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['pdf', 'PDF']], (format) => put({ format: format as AppSettings['format'] }))}
    {@render tick('pdfNotes', s.pdf_notes, (pdf_notes) => put({ pdf_notes }))}
    <SettingsRow text={t('filename')} hint="{t('sample')}: {sample}" buttons wide>
      <input class="input pattern" aria-label={t('filename')} bind:this={pattern} value={s.pattern} onchange={(e) => put({ pattern: e.currentTarget.value })} />
      <small>{t('filenameHint')}</small>{#each tokens as [v, name] (v)}<button type="button" class="btn small" onclick={() => token(v)}>{t(name)}</button>{/each}
    </SettingsRow>
  </SettingsCard>

  {#if extension}
    <div class="extension">
      <SettingsCard title={t('extension')}>
        <SettingsRow text={t('extensionHint')} hint={extension.ready ? t('extensionReady') : ''} buttons>
          {#if !extension.ready}<button type="button" class="btn primary" onclick={installExtension}>{t('extensionInstall')}</button>
          {:else if !steps}<button type="button" class="btn" onclick={installExtension}>{t('extensionSteps')}</button>{/if}
        </SettingsRow>
        {#if steps}
          <SettingsBlock>
            <ol>
              <li>{t('extensionOpen')}{@render copyable('chrome://extensions')}</li>
              <li>{t('extensionMode')}</li>
              <li>{t('extensionLoad')}{@render copyable(extension.folder)}<small>{t(mac ? 'extensionPasteMac' : 'extensionPaste')} <button type="button" class="link" onclick={() => act(api.extensionShow)}>{t('showFile')}</button></small></li>
            </ol>
            <p>{t('extensionDone')}</p>
          </SettingsBlock>
        {/if}
      </SettingsCard>
    </div>
  {/if}

  <SettingsCard title={t('behaviour')}>
    {@render tick('edgeTab', s.tab.visible, (visible) => put({ tab: { ...s.tab, visible } }), 'edgeTabHint')}
    {@render tick('autostart', auto, (on) => act(async () => (auto = await api.setAutostart(on))))}
    {@render choice('theme', s.theme, [['system', t('system')], ['light', t('light')], ['dark', t('dark')]], (theme) => put({ theme: theme as AppSettings['theme'] }))}
    {@render choice('language', s.language, [['system', t('system')], ['hu', 'Magyar'], ['en', 'English']], (language) => put({ language: language as AppSettings['language'] }))}
  </SettingsCard>

  <AboutCard
    title={t('about')} app="Perecix Capture" version="{t('version')} {app.info.version}" license={t('license')} {result}
    checkLabel={t(checking ? 'checking' : 'checkUpdate')} busy={checking} quitLabel={t('quit')} oncheck={check} onquit={() => api.quit()}
  />
</SettingsPage>

<style>
  .problem {
    margin-bottom: 16px;
  }
  small {
    color: var(--muted);
    font-size: 12.5px;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-ink);
    font-size: inherit;
    text-decoration: underline;
  }
  ol {
    display: grid;
    gap: 12px;
    margin: 0;
    padding-left: 22px;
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
  .pattern {
    width: 100%;
  }
</style>
