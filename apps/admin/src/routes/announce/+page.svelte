<script lang="ts">
  /**
   * Announcer: each committed result as a script to read over the PA, newest first, in big type.
   * Follows the newest result automatically until you step back through older ones. Read-only.
   */
  import { chipStyle } from '@mgs/ui';
  import { data } from '$lib/data.svelte';
  import { buildScript } from '$lib/announce';

  const results = $derived(
    data.contests
      .filter((c) => c.status === 'committed' && c.committedAt != null)
      .sort((a, b) => (b.committedAt ?? 0) - (a.committedAt ?? 0)),
  );

  // Pinned by contest id (not index) so a new result arriving doesn't move what you're reading.
  // null = follow the newest.
  let pinned = $state<string | null>(null);
  const idx = $derived(pinned ? Math.max(0, results.findIndex((c) => c.id === pinned)) : 0);
  const current = $derived(results[idx] ?? null);
  const script = $derived(
    current ? buildScript(current, { forms: data.forms, events: data.events, records: data.records, standings: data.standings }) : null,
  );
  const newer = $derived(idx);

  function go(i: number) {
    const c = results[Math.min(Math.max(i, 0), results.length - 1)];
    pinned = !c || i <= 0 ? null : c.id;
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (e.key === 'ArrowLeft') go(idx + 1); // older
    else if (e.key === 'ArrowRight') go(idx - 1); // newer
    else if (e.key === 'Home') go(0);
    else return;
    e.preventDefault();
  }

  const time = (ms: number | null) =>
    ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
</script>

<svelte:window onkeydown={onKey} />

<div class="page-head">
  <div>
    <h2>Announcer</h2>
    <div class="lede">Read each result over the PA. Newest first; it moves on by itself when a new result is committed.</div>
  </div>
</div>

{#if !results.length}
  <section class="card empty">No results committed yet. They appear here the moment the tent commits one.</section>
{:else if current && script}
  {#if newer > 0}
    <button class="newer" onclick={() => go(0)}>
      {newer} newer result{newer === 1 ? '' : 's'} — jump to the latest →
    </button>
  {/if}
  <section class="stage" data-theme="dark" aria-live="polite" aria-labelledby="announce-heading">
    <div class="meta">
      <span>Result {results.length - idx} of {results.length}</span>
      <span>· committed {time(current.committedAt)}</span>
      {#if idx === 0}<span class="latest">Latest</span>{/if}
      {#if script.correction}<span class="corr">Correction</span>{/if}
    </div>
    <h3 id="announce-heading">{script.heading}</h3>
    <div class="podium">
      {#each script.podium as p (p.formId)}
        <span class="pl"><b class="pos">{p.position}</b><span class="chip" style={chipStyle(p.form?.colour ?? '#555')}>{p.form?.label ?? p.formId}</span></span>
      {/each}
    </div>
    <div class="script">
      {#each script.lines as line, i (i)}
        <p>{line}</p>
      {/each}
    </div>
  </section>
  <div class="controls">
    <button class="btn btn-lg" disabled={idx >= results.length - 1} onclick={() => go(idx + 1)}>← Older</button>
    <button class="btn btn-lg" disabled={idx === 0} onclick={() => go(idx - 1)}>Newer →</button>
    <span class="muted keys">Keys: ← → to move, Home for the latest</span>
  </div>
{/if}

<style>
  .empty { padding: 2rem; text-align: center; color: var(--text-muted); font-size: 1.1rem; }
  .newer {
    display: block; width: 100%; margin-bottom: 0.8rem; padding: 0.75rem 1rem; border-radius: var(--r-md);
    border: 2px solid var(--warn); background: var(--warn-soft); color: var(--text); font: inherit; font-weight: 800;
    cursor: pointer; text-align: left;
  }
  .stage {
    background: var(--bg); color: var(--text); border-radius: var(--r-lg);
    padding: clamp(1.2rem, 3vw, 2.4rem); display: flex; flex-direction: column; gap: 1rem;
    box-shadow: var(--shadow-lg);
  }
  .meta { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; color: var(--text-muted); font-weight: 700; }
  .latest, .corr {
    font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; padding: 0.2rem 0.6rem; border-radius: var(--r-pill);
  }
  .latest { background: var(--mgs-lime); color: var(--mgs-ink); }
  .corr { background: var(--warn-soft); color: var(--warn); }
  h3 { margin: 0; font-size: clamp(1.8rem, 4vw, 3rem); color: var(--heading); }
  .podium { display: flex; gap: 1rem; flex-wrap: wrap; }
  .pl { display: inline-flex; align-items: center; gap: 0.45rem; }
  .pos { font-size: 1.3rem; color: var(--text-muted); }
  .chip { font-weight: 900; font-size: 1.3rem; padding: 0.1em 0.5em; border-radius: 0.35em; }
  .script p { margin: 0 0 0.6em; font-size: clamp(1.4rem, 3vw, 2.3rem); line-height: 1.35; font-weight: 600; }
  .script p:last-child { margin-bottom: 0; }
  .controls { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; margin-top: 1rem; }
  .keys { font-size: 0.85rem; }
</style>
