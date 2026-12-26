<script lang="ts">
  // The tab at the edge of the screen, the same as in the other Perecix apps, with this app's sign on it.
  import { listen } from '@tauri-apps/api/event';
  import EdgeTab from 'perecix-common/EdgeTab.svelte';
  import { onMount } from 'svelte';
  import { api } from '../lib/api';
  import { app, set } from '../lib/info.svelte';
  import { t } from '../lib/ui.svelte';

  let look = $state<{ edge: string; dragging: boolean }>({ edge: 'right', dragging: false }), open = $state(false);

  onMount(() => {
    void api.tabLook().then((v) => (look = v));
    const offs = [listen<typeof look>('tab', (e) => (look = e.payload)), listen<boolean>('tab-panel', (e) => (open = e.payload))];
    return () => offs.forEach((o) => void o.then((f) => f()));
  });

  const menu = () => [
    { id: 'open', text: t('openMain'), action: () => void api.openView('library') },
    { id: 'settings', text: t('settings'), action: () => void api.openView('settings') },
    { id: 'hide', text: t('hideTab'), action: () => void set({ tab: { ...app.info.settings.tab, visible: false } }) },
  ];
</script>

<EdgeTab {...look} {open} {menu} label={t('edgeTab')} tip={t('edgeTabTip')} ondragstart={() => void api.tabDragStart()} ondragend={() => void api.tabDragEnd()} ontoggle={() => void api.tabToggle()}>
  <svg viewBox="40 40 120 120" aria-hidden="true"><path d="M72 48V128H152M48 72H102M128 98V152" /></svg>
</EdgeTab>

<style>
  svg {
    width: 13px;
    height: 13px;
  }
  path {
    fill: none;
    stroke: currentColor;
    stroke-width: 18;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
