<script lang="ts">
  // The frame around what is being recorded, over the whole screen. It is not in the recording, and clicks go through it.
  import { listen } from '@tauri-apps/api/event';
  import { onMount } from 'svelte';
  import { api, type Recording } from '../lib/api';

  let v = $state.raw<Recording | null>(null);
  onMount(() => {
    const off = listen<Recording>('video', (e) => e.payload.stage && (v = e.payload));
    void api.video().then(async (now) => {
      v = now;
      await api.ready();
    });
    return () => void off.then((f) => f());
  });
  const live = $derived(v?.stage === 'live' || v?.stage === 'busy');
</script>

{#if v}<div class={{ live, all: v.hole.w > innerWidth - 4 && v.hole.h > innerHeight - 4 }} style="left: {v.hole.x}px; top: {v.hole.y}px; width: {v.hole.w}px; height: {v.hole.h}px"></div>{/if}

<style>
  div {
    position: fixed;
    outline: 3px solid #1fa971;
    box-shadow: 0 0 0 9999px rgba(14, 18, 16, 0.55), inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  }
  /* Outside the screen it would not be seen. */
  .all {
    outline-offset: -3px;
  }
  .live {
    outline-color: #d43d2a;
    box-shadow: 0 0 0 9999px rgba(14, 18, 16, 0.25), inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  }
</style>
