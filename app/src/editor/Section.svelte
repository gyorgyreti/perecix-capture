<script lang="ts">
  // One effect: its row opens the settings, the switch turns it on. Without `flip` it is only a group of settings.
  import type { Snippet } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  let { name, on, flip, children }: { name: string; on?: boolean; flip?: (on: boolean) => void; children: Snippet } = $props();
  let open = $state(false);
</script>

<section>
  <div class="head">
    <button type="button" class="name" aria-expanded={open} onclick={() => (open = !open)}><span class="turn"><Icon name="next" size={14} /></span>{name}</button>
    {#if flip}
      <button
        type="button" class="switch" role="switch" aria-checked={on} aria-label={name}
        onclick={() => {
          flip(!on);
          if (!on) open = true;
        }}
      ><span></span></button>
    {/if}
  </div>
  {#if open}<div class="body">{@render children()}</div>{/if}
</section>

<style>
  section {
    border-top: 1px solid var(--border);
  }
  .head {
    display: flex;
    align-items: center;
  }
  .name {
    flex: 1;
    height: 42px;
    padding: 0;
    border: 0;
    background: transparent;
    font-size: 13.5px;
    text-align: left;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .head:hover .name {
    color: var(--accent-ink);
  }
  .turn {
    width: 20px;
    height: 20px;
    margin-left: -3px;
    border-radius: 6px;
    background: var(--surface-2);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.12s;
  }
  .name[aria-expanded='true'] {
    font-weight: 600;
  }
  .name[aria-expanded='true'] .turn {
    transform: rotate(90deg);
  }
  .body {
    padding: 2px 0 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .switch {
    width: 38px;
    height: 22px;
    flex: none;
    padding: 2px;
    border: 0;
    border-radius: 11px;
    background: var(--border-strong);
    display: flex;
  }
  .switch span {
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: #ffffff;
    transition: transform 0.12s;
  }
  .switch[aria-checked='true'] {
    background: var(--accent-line);
  }
  .switch[aria-checked='true'] span {
    transform: translateX(16px);
  }
</style>
