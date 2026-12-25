<script lang="ts">
  // The main window: the library, the settings, or the editor.
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import EditorView from '../editor/Editor.svelte';
  import type { Editor } from '../editor/state.svelte';
  import { api, type View } from '../lib/api';
  import { appHost } from '../lib/app-host';
  import Library from './Library.svelte';

  let view = $state.raw<View | null>(null), ed: Editor | null = null;
  const host = appHost(() => go({ name: 'library', id: null }));

  async function go(next: View) {
    if (next.name === 'editor' && view?.name === 'editor' && ed) {
      if (next.id) await ed.open(next.id);
      return;
    }
    // What was drawn last is saved before the library shows it.
    if (view?.name === 'editor') await ed?.flush();
    ed = null;
    view = next;
  }

  onMount(() => {
    const off = listen<View>('view', (e) => void go(e.payload));
    void off.then(async () => {
      if (!view) view = await api.startView();
      await api.ready();
    });
    return () => void off.then((f) => f());
  });
</script>

{#if view?.name === 'editor'}
  <EditorView {host} id={view.id} ready={(e) => (ed = e)} />
{:else if view}
  <Library page={view.name} open={(id) => go({ name: 'editor', id })} turn={(name) => go({ name, id: null })} />
{/if}
