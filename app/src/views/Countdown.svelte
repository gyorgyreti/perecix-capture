<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/ui.svelte';

  let left = $state(0), whole = $state(1);
  onMount(() => {
    let end = 0, timer = 0;
    const show = () => {
      left = Math.max(0, end - Date.now());
      if (left) timer = window.setTimeout(show, left % 1000 || 1000);
    };
    void api.countdownLeft().then((ms) => {
      end = Date.now() + ms;
      whole = ms;
      show();
      void api.ready();
    });
    return () => clearTimeout(timer);
  });
</script>

<button type="button" title={t('stopCount')} onclick={() => api.cancel()}>
  <svg viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="50" /><circle class="left" cx="60" cy="60" r="50" pathLength="1" style="animation-duration: {whole}ms" />
  </svg>
  <span role="timer">{Math.ceil(left / 1000)}</span>
</button>

<style>
  button {
    position: fixed;
    inset: 15px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: rgba(20, 20, 20, 0.88);
    color: #ffffff;
    display: grid;
    place-items: center;
  }
  svg,
  span {
    grid-area: 1 / 1;
  }
  svg {
    width: 100%;
    transform: rotate(-90deg);
  }
  circle {
    fill: none;
    stroke: rgba(255, 255, 255, 0.18);
    stroke-width: 6;
  }
  .left {
    stroke: #3ccb8b;
    stroke-linecap: round;
    stroke-dasharray: 1;
    animation: run linear forwards;
  }
  @keyframes run {
    to {
      stroke-dashoffset: 1;
    }
  }
  span {
    font-size: 54px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
</style>
