<script lang="ts">
  let { name, value, min, max, set }: { name: string; value: number; min: number; max: number; set: (v: number) => void } = $props();
</script>

<label>
  <span>{name}<output>{Math.round(value)}</output></span>
  <input type="range" {min} {max} {value} oninput={(e) => set(Number(e.currentTarget.value))} />
</label>

<style>
  label {
    display: block;
    font-size: 13px;
  }
  span {
    display: flex;
    justify-content: space-between;
    margin-bottom: 4px;
  }
  output {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
