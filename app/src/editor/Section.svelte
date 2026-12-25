<script lang="ts">
  // One effect: its name opens the settings, the switch turns it on.
  import type { Snippet } from 'svelte';
  let { name, on, flip, children }: { name: string; on: boolean; flip: (on: boolean) => void; children: Snippet } = $props();
  let open = $state(false);
</script>

<section>
  <div class="head">
    <button type="button" class="name" aria-expanded={open} onclick={() => (open = !open)}>{name}</button>
    <button
      type="button" class="switch" role="switch" aria-checked={on} aria-label={name}
      onclick={() => {
        flip(!on);
        if (!on) open = true;
      }}
    ><span></span></button>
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
  }
  .body {
    padding: 2px 0 14px;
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
