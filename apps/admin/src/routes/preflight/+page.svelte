<script lang="ts">
  import { onMount } from 'svelte';
  import { getSeasonId, isDryRun } from '@mgs/firebase';
  import { data } from '$lib/data.svelte';
  import { preflightChecks, preflightSummary } from '$lib/preflight';

  let now = $state(new Date());
  onMount(() => {
    const t = setInterval(() => (now = new Date()), 30_000);
    return () => clearInterval(t);
  });

  const checks = $derived(
    preflightChecks({
      seasonId: getSeasonId(),
      dryRun: isDryRun(),
      config: data.config,
      forms: data.forms,
      events: data.events,
      contests: data.contests,
      records: data.records,
      standings: data.standings,
      control: data.control,
      broadcast: data.broadcast,
      schedule: data.schedule,
      codes: data.accessCodes,
      waiting: [...data.submissions, ...data.clarifying],
      adminCount: data.admins.length,
      now,
    }),
  );
  const sum = $derived(preflightSummary(checks));
  const LABEL = { ok: 'Ready', warn: 'Check', fail: 'Fix' } as const;
</script>

<div class="page-head">
  <div>
    <h2>Pre-flight</h2>
    <div class="lede">Run through this the day before and again that morning. It checks itself as things change.</div>
  </div>
</div>

{#if !data.ready}
  <div class="card"><div class="loading-state">Loading…</div></div>
{:else}
  <div class="verdict card" class:v-fail={sum.fail} class:v-warn={!sum.fail && sum.warn} role="status">
    {#if sum.fail}
      <b>{sum.fail} {sum.fail === 1 ? 'thing' : 'things'} to fix</b>{sum.warn ? `, and ${sum.warn} to check` : ''} before Sports Day starts.
    {:else if sum.warn}
      <b>Nearly there:</b> {sum.warn} {sum.warn === 1 ? 'thing' : 'things'} to check.
    {:else}
      <b>All set.</b> Everything the tent can check is ready.
    {/if}
  </div>

  <ul class="checks card" aria-label="Pre-flight checks">
    {#each checks as c (c.id)}
      <li class="check c-{c.status}" data-check={c.id}>
        <span class="pill p-{c.status}">{LABEL[c.status]}</span>
        <div class="body">
          <div class="title">{c.title}</div>
          <div class="detail">{c.detail}</div>
        </div>
        {#if c.fix && c.status !== 'ok'}
          <a class="btn btn-sm" href={c.fix.href}>{c.fix.label}</a>
        {/if}
      </li>
    {/each}
  </ul>

  <p class="muted foot">
    Not checked here: the paper backup sheets are printed, the kiosk screen is set never to sleep, and one
    rehearsal result has gone from a phone to the board (RUNBOOK, "T-minus").
  </p>
{/if}

<style>
  .verdict { padding: 0.85rem 1.1rem; border-left: 6px solid var(--up); background: var(--up-soft); font-size: 1.05rem; margin-bottom: 1rem; }
  .verdict.v-warn { border-left-color: var(--warn); background: var(--warn-soft); }
  .verdict.v-fail { border-left-color: var(--danger); background: var(--danger-soft); }
  .checks { list-style: none; margin: 0; padding: 0; overflow: hidden; }
  .check {
    display: grid; grid-template-columns: 4.2rem 1fr auto; gap: 0.85rem; align-items: center;
    padding: 0.8rem 1rem; border-bottom: 1px solid var(--border);
  }
  .check:last-child { border-bottom: 0; }
  .c-fail { box-shadow: inset 4px 0 0 var(--danger); }
  .c-warn { box-shadow: inset 4px 0 0 var(--warn); }
  .pill {
    justify-self: start; font-size: 0.75rem; font-weight: 800; padding: 0.15rem 0.6rem;
    border-radius: var(--r-pill); border: 1px solid transparent;
  }
  .p-ok { background: var(--up-soft); color: var(--up-text, var(--up)); }
  .p-warn { background: var(--warn-soft); color: var(--warn); border-color: color-mix(in srgb, var(--warn) 35%, transparent); }
  .p-fail { background: var(--danger-soft); color: var(--danger); border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
  .title { font-weight: 800; }
  .detail { font-size: 0.86rem; color: var(--text-muted); margin-top: 0.1rem; }
  .btn-sm { min-height: 36px; padding: 0.25rem 0.8rem; font-size: 0.82rem; }
  .foot { font-size: 0.82rem; margin-top: 0.75rem; }
  @media (max-width: 560px) {
    .check { grid-template-columns: 1fr auto; }
    .pill { grid-column: 1 / -1; }
  }
  @media (forced-colors: active) {
    .pill { border-color: CanvasText; }
    .c-fail, .c-warn { box-shadow: none; border-left: 4px solid CanvasText; }
  }
</style>
