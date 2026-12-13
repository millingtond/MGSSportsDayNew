<script lang="ts">
  import { season } from '$lib/season.svelte';
  // A notice from the results tent ("Relays moved to 14:30"), on every public view until cleared.
  let { big = false }: { big?: boolean } = $props();
  const notice = $derived(season.control?.notice?.message ? season.control.notice : null);
</script>

<div class="notice-slot" role="status" aria-live="polite">
  {#if notice}
    {#key notice.at}
      <div class="notice" class:big>
        <span class="label">📣 Notice</span>
        <span class="msg">{notice.message}</span>
      </div>
    {/key}
  {/if}
</div>

<style>
  .notice {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    padding: 0.6rem 1rem;
    margin: 0.4rem 0;
    border-radius: var(--r-md);
    background: var(--brand-soft);
    border: 1px solid color-mix(in srgb, var(--brand) 35%, var(--border));
    border-left: 6px solid var(--highlight);
    color: var(--heading);
    animation: drop 420ms var(--ease-out, ease-out) both;
  }
  .label {
    flex: none;
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .msg {
    font-weight: 800;
    font-size: 1.05rem;
    overflow-wrap: anywhere;
    text-wrap: balance;
  }
  .notice.big {
    padding: 0.9rem 1.4rem;
  }
  .notice.big .label {
    font-size: 0.95rem;
  }
  .notice.big .msg {
    font-size: clamp(1.4rem, 2.4vw, 2.2rem);
  }
  @keyframes drop {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .notice {
      animation: none;
    }
  }
  @media (forced-colors: active) {
    .notice {
      border: 2px solid CanvasText;
    }
  }
</style>
