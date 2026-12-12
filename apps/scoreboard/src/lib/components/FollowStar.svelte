<script lang="ts">
  /** The ☆/★ toggle that pins a form for "Follow my form". Hidden on the kiosk. */
  import { follow, followEnabled, toggleFollow } from '$lib/follow.svelte';
  let { formId, label }: { formId: string; label: string } = $props();
  const on = $derived(follow.formId === formId);
</script>

{#if followEnabled}
  <button
    class="star"
    class:on
    aria-pressed={on}
    aria-label={on ? `Stop following ${label}` : `Follow ${label}`}
    onclick={() => toggleFollow(formId)}>{on ? '★' : '☆'}</button
  >
{/if}

<style>
  .star {
    flex: none;
    border: 0;
    background: transparent;
    /* a thumb-sized target without growing the row */
    padding: 0.4rem 0.5rem;
    margin: -0.4rem -0.3rem;
    font: inherit;
    font-size: 1rem;
    line-height: 1;
    color: var(--text-muted);
    border-radius: var(--r-sm);
    cursor: pointer;
  }
  .star.on { color: var(--gold-text); }
  .star:hover { background: var(--surface-2); }
</style>
