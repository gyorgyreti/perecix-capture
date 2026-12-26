<script lang="ts">
  // The main window: the library, the settings, or the editor.
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import EditorView from '../editor/Editor.svelte';
  import type { Editor } from '../editor/state.svelte';
  import Cutter from '../cutter/Cutter.svelte';
  import { api, type AppItem, type View } from '../lib/api';
  import { appHost } from '../lib/app-host';
  import Library from './Library.svelte';

  let view = $state.raw<View | null>(null), film = $state.raw<AppItem | null>(null), ed: Editor | null = null, flush: (() => Promise<void>) | null = null;
  const host = appHost(() => go({ name: 'library', id: null }));

  async function go(next: View) {
    const item = next.name === 'editor' && next.id ? await api.item(next.id).catch(() => null) : null;
    if (item?.film) {
      await ed?.flush();
      await flush?.();
      ed = flush = null;
      film = item;
      view = next;
      return;
    }
    if (film) {
      await flush?.();
      flush = film = null;
      // Without this the editor would think that a picture is open.
      view = null;
    }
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
      if (!view) await go(await api.startView());
      await api.ready();
    });
    return () => void off.then((f) => f());
  });
</script>

{#if film}
  {#key film.id}<Cutter item={film} library={() => go({ name: 'library', id: null })} open={(id) => go({ name: 'editor', id })} ready={(f) => (flush = f)} />{/key}
{:else if view?.name === 'editor'}
  <EditorView {host} id={view.id} ready={(e) => (ed = e)} />
{:else if view}
  <Library page={view.name} open={(id) => go({ name: 'editor', id })} turn={(name) => go({ name, id: null })} />
{/if}
