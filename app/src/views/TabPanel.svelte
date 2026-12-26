<script lang="ts">
  // What opens from the tab: every kind of capture, with its hotkey.
  import { listen } from '@tauri-apps/api/event';
  import PanelCard from 'perecix-common/PanelCard.svelte';
  import PanelRow from 'perecix-common/PanelRow.svelte';
  import { onMount } from 'svelte';
  import { api, type Action, type Recording } from '../lib/api';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import { app, keyLabel } from '../lib/info.svelte';
  import Logo from '../lib/Logo.svelte';
  import type { Key } from '../lib/messages';
  import { t } from '../lib/ui.svelte';

  const kinds: [Action, IconName, Key][] = [
    ['area', 'area', 'area'], ['window', 'window', 'window'], ['screen', 'screen', 'screen'], ['again', 'again', 'again'], ['video', 'video', 'recordVideo'], ['bar', 'dots', 'allInOne'], ['clipboard', 'clipboard', 'openClipboard'],
  ];
  let filming = $state(false);

  onMount(() => {
    const off = listen<Recording>('video', (e) => (filming = !!e.payload.stage));
    void api.video().then((v) => (filming = !!v.stage));
    return () => void off.then((f) => f());
  });
  function open() {
    void api.tabClose();
    void api.openView('library');
  }
</script>

<PanelCard label="Perecix Capture" openLabel={t('openMain')} onopen={open} onclose={() => void api.tabClose()} onheight={(h) => void api.tabHeight(h)}>
  {#snippet logo()}<Logo size={15} />{/snippet}
  {#snippet openIcon()}<Icon name="edit" />{/snippet}
  {#each kinds as [id, sign, name] (id)}
    {@const stop = id === 'video' && filming}
    <PanelRow text={t(stop ? 'stopVideo' : name)} keys={app.info.settings.hotkeys[id] && !app.info.taken.includes(id) ? keyLabel(app.info.settings.hotkeys[id]) : ''} onclick={() => void api.tabCapture(id)}>
      {#snippet icon()}<Icon name={stop ? 'stop' : sign} size={18} />{/snippet}
    </PanelRow>
  {/each}
</PanelCard>
