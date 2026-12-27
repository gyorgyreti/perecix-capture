<script lang="ts">
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../../src/lib/Icon.svelte';
  import Logo from '../../src/lib/Logo.svelte';
  import type { Key } from '../../src/lib/messages';
  import { t } from '../../src/lib/ui.svelte';
  import type { Kind, State } from './background';

  let now = $state<State>({});
  const kinds: [Kind, IconName, Key, Key][] = [
    ['full', 'page', 'fullPage', 'fullPageHint'],
    ['visible', 'screen', 'visible', 'visibleHint'],
    ['area', 'area', 'selectArea', 'selectAreaHint'],
    ['element', 'element', 'element', 'elementHint'],
  ];

  onMount(() => {
    const hear = (m: { state?: State }) => {
      if (m.state) now = m.state;
    };
    chrome.runtime.onMessage.addListener(hear);
    // The background notices when the popup is closed.
    chrome.runtime.connect();
    void chrome.runtime.sendMessage({ ask: true }).then((s: State) => (now = s ?? {}));
    return () => chrome.runtime.onMessage.removeListener(hear);
  });

  async function start(kind: Kind) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    now = { busy: { n: 0, all: 1 } };
    await chrome.runtime.sendMessage({ start: kind, tab });
    // The page needs the pointer now.
    if (kind === 'area' || kind === 'element') setTimeout(() => !now.error && window.close(), 150);
  }
</script>

<section aria-label="Perecix Capture">
  <div class="logo"><Logo size={15} /></div>
  {#if now.busy}
    <div class="busy" role="status">
      <b>{t('capturing')}</b>
      <progress value={now.busy.n} max={now.busy.all}></progress>
      <div class="row"><span class="muted">{now.busy.all > 1 ? t('part', { n: now.busy.n + 1, all: now.busy.all }) : ''}</span>
        <button type="button" class="btn small" onclick={() => chrome.runtime.sendMessage({ cancel: true })}>{t('cancel')}</button></div>
    </div>
  {:else}
    {#if now.error}<p class="error" role="alert">{t(now.error)}</p>{/if}
    {#each kinds as [kind, icon, name, hint] (kind)}
      <button type="button" class="kind" onclick={() => start(kind)}><span class="tile"><Icon name={icon} size={18} /></span><span><b>{t(name)}</b><span class="muted">{t(hint)}</span></span></button>
    {/each}
    <hr />
    <button type="button" class="kind thin" onclick={() => chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') })}><Icon name="grid" />{t('recent')}</button>
    <p class="muted foot">{t('onlyThisTab')}</p>
  {/if}
</section>

<style>
  section {
    width: 320px;
    padding: 10px;
    background: var(--surface);
  }
  .logo {
    padding: 6px 12px 8px;
  }
  .kind {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 56px;
    padding: 8px 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    text-align: left;
  }
  .kind:hover {
    background: var(--surface-2);
  }
  .thin {
    min-height: 40px;
  }
  .tile {
    width: 36px;
    height: 36px;
    flex: none;
    border-radius: 9px;
    background: var(--accent-soft);
    color: var(--accent-ink);
    display: grid;
    place-items: center;
  }
  b {
    display: block;
    font-weight: 600;
  }
  .kind .muted,
  .foot {
    font-size: 12.5px;
  }
  hr {
    margin: 6px 12px;
    border: 0;
    border-top: 1px solid var(--border);
  }
  p {
    margin: 4px 12px 8px;
  }
  .busy {
    padding: 8px 12px 12px;
  }
  progress {
    display: block;
    width: 100%;
    height: 8px;
    margin: 10px 0 8px;
    accent-color: var(--accent-line);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13px;
  }
</style>
