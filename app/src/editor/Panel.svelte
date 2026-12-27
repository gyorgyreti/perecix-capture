<script lang="ts">
  // The column of the settings, beside the picture.
  import type { Snippet } from 'svelte';
  import { t } from '../lib/ui.svelte';
  import Roll from './Roll.svelte';
  import Side from './Side.svelte';
  import type Stage from './Stage.svelte';
  import type { Editor } from './state.svelte';

  /** `first`: what comes before the settings, under the title. */
  let { ed, stage, first }: { ed: Editor; stage: Stage | undefined; first?: Snippet } = $props();

  /** Something was set in the side panel while a text is written: the writing goes on, unless another field is being used. */
  function settled() {
    if (!ed.setting) return;
    setTimeout(() => {
      ed.setting = false;
      if (ed.writing && !document.activeElement?.matches('input:not([type=range]), textarea')) stage?.goOn();
    });
  }
</script>

<svelte:window onpointerup={settled} onpointercancel={settled} />

<Roll><aside aria-label={t('toolSettings')} onpointerdown={() => (ed.setting = !!ed.writing)}
  onfocusout={(e) => ed.setting || !ed.writing || (e.relatedTarget as Element | null)?.closest('aside, .stage textarea') || ed.stopWriting()}>
  {#if ed.doc}<Side {ed} {first} write={(s) => stage?.write(s)} />{/if}
</aside></Roll>

<style>
  aside {
    width: 236px;
    min-height: 100%;
    padding: 18px 16px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    border-left: 1px solid var(--border);
    background: var(--surface);
  }
</style>
