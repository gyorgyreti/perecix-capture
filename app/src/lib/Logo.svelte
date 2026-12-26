<script lang="ts">
  import Logo from 'perecix-common/Logo.svelte';

  let { size = 16 }: { size?: number } = $props();
</script>

<Logo app="Capture" {size} view="40 40 120 120" dot={[128, 72]} path="M72 48V128H152M48 72H102M128 98V152" />
