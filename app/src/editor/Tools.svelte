<script lang="ts">
  // The column of the tools.
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/ui.svelte';
  import Roll from './Roll.svelte';
  import type { Editor, Tool } from './state.svelte';

  let { ed, groups }: { ed: Editor; groups: Tool[][] } = $props();
</script>

<Roll><div class="tools" role="toolbar" aria-label={t('tools')} aria-orientation="vertical">
  {#each groups as g, i (i)}
    {#if i}<hr />{/if}
    {#each g as k (k)}<button type="button" aria-pressed={ed.tool === k} disabled={!ed.doc} onclick={() => ed.pick(k)}><Icon name={k} size={18} />{t(k)}</button>{/each}
  {/each}
</div></Roll>

<style>
  .tools {
    width: 92px;
    min-height: 100%;
    padding: 8px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
    border-right: 1px solid var(--border);
    background: var(--surface);
  }
  .tools button {
    width: 78px;
    height: 42px;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    font-size: 11.5px;
    line-height: 1.2;
  }
  /* On a lower window everything still fits; on an even lower one it can be scrolled, and Roll shows that. */
  @media (max-height: 840px) {
    .tools button {
      height: 36px;
      font-size: 11px;
    }
    .tools {
      padding: 4px 0;
    }
  }
  .tools button:hover:enabled {
    background: var(--surface-2);
  }
  .tools button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .tools button[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  hr {
    width: 44px;
    margin: 3px 0;
    border: 0;
    border-top: 1px solid var(--border);
  }
</style>
