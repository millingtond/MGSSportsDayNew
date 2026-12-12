<script lang="ts">
  /**
   * The followed form's own line under the masthead (place, points, unfollow), and a small
   * "your form scored" toast whenever its total goes up while the board is live.
   */
  import { ordinal, chipStyle } from '@mgs/ui';
  import { season, YEAR_META } from '$lib/season.svelte';
  import { follow, setFollow } from '$lib/follow.svelte';

  const f = $derived(follow.formId ? (season.standings?.forms?.[follow.formId] ?? null) : null);
  const live = $derived((season.control?.mode ?? 'live') === 'live');

  let toast = $state<{ id: number; text: string } | null>(null);
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastId: string | null = null;
  let lastTotal: number | null = null;

  $effect(() => {
    const id = follow.formId;
    const total = f?.total ?? null;
    // A new form (or the first data): take a baseline, announce nothing.
    if (id !== lastId || lastTotal === null || total === null) {
      lastId = id;
      lastTotal = total;
      return;
    }
    if (!live) {
      lastTotal = total; // never leak a score during suspense / the reveal
      return;
    }
    if (total > lastTotal) {
      const gained = total - lastTotal;
      // Where did they finish? The newest result that placed them.
      const recent = season.standings?.recentResults?.[0];
      const c = recent ? season.contests.find((x) => x.id === recent.contestId) : undefined;
      const pos = c?.placements.find((p) => p.formId === id)?.position;
      const where = pos && recent ? `${ordinal(pos)} in ${recent.label} · ` : '';
      const t = { id: ++seq, text: `${f!.label}: ${where}+${gained} pts · now ${ordinal(f!.yearPos)} in ${YEAR_META[f!.year]?.label ?? f!.year}` };
      toast = t;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (toast?.id === t.id) toast = null;
      }, 6500);
    }
    lastTotal = total;
  });
</script>

{#if f && live}
  <div class="follow-bar" aria-label="The form you follow">
    <span class="star" aria-hidden="true">★</span>
    <span class="chip fchip" style={chipStyle(f.colour)}>{f.code}</span>
    <span class="txt">
      Following <b>{f.label}</b> · <b>{ordinal(f.yearPos)}</b> in {YEAR_META[f.year]?.label ?? f.year} · <b class="num">{f.total}</b> pts
    </span>
    <button class="unfollow" onclick={() => setFollow(null)} aria-label="Stop following {f.label}">✕</button>
  </div>
{:else if !follow.formId && live && season.standings}
  <p class="follow-hint">☆ Tap the star by any form to follow it on this phone</p>
{/if}

{#if toast}
  {#key toast.id}
    <div class="follow-toast" role="status" aria-live="polite">★ {toast.text}</div>
  {/key}
{/if}

<style>
  .follow-bar {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin: 0.6rem 0 0;
    padding: 0.5rem 0.6rem 0.5rem 0.8rem;
    border-radius: var(--r-md);
    background: var(--surface);
    box-shadow: inset 0 0 0 2px var(--highlight);
    font-size: 0.92rem;
  }
  .star { color: var(--gold-text); font-size: 1.05rem; }
  .fchip { min-width: 2.2rem; height: 1.8rem; padding: 0 0.45rem; font-size: 0.85rem; }
  .txt { flex: 1; min-width: 0; }
  .unfollow {
    border: 0;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 1rem;
    padding: 0.35rem 0.5rem;
    border-radius: var(--r-sm);
    cursor: pointer;
  }
  .unfollow:hover { background: var(--surface-2); color: var(--text); }
  .follow-hint { margin: 0.55rem 0 0; font-size: 0.82rem; color: var(--text-muted); text-align: center; }
  .follow-toast {
    position: fixed;
    left: 50%;
    bottom: calc(1rem + env(safe-area-inset-bottom));
    transform: translateX(-50%);
    z-index: 60;
    max-width: min(92vw, 34rem);
    padding: 0.7rem 1rem;
    border-radius: var(--r-md);
    background: var(--mgs-navy);
    color: #fff;
    font-weight: 600;
    font-size: 0.95rem;
    box-shadow: var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.25));
    animation: rise 0.35s var(--ease-out);
  }
  @keyframes rise {
    from { opacity: 0; transform: translate(-50%, 0.6rem); }
  }
  @media (prefers-reduced-motion: reduce) {
    .follow-toast { animation: none; }
  }
</style>
