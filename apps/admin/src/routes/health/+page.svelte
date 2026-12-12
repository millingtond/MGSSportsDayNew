<script lang="ts">
  import { onMount } from 'svelte';
  import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb, paths, getSeasonId } from '@mgs/firebase';
  import { eventDayPhase, formatClock } from '@mgs/ui';
  import type { Submission } from '@mgs/config-types';
  import { data } from '$lib/data.svelte';
  import { recomputeStandings } from '$lib/api';
  import { toast, errMessage } from '$lib/toast.svelte';
  import { stationHealth, formatDuration, QUIET_MIN, type StationStatus } from '$lib/health';

  // Every submission this season (the shared data layer only holds pending ones).
  let subs = $state<Submission[]>([]);
  let loaded = $state(false);
  let nowMs = $state(Date.now());
  onMount(() => {
    const unsub: Unsubscribe = onSnapshot(
      query(collection(getDb(), paths.submissions()), where('seasonId', '==', getSeasonId())),
      (snap) => {
        subs = snap.docs.map((d) => d.data() as Submission);
        loaded = true;
      },
      () => (loaded = true),
    );
    const t = setInterval(() => (nowMs = Date.now()), 15_000);
    return () => {
      unsub();
      clearInterval(t);
    };
  });

  const isEventDay = $derived(eventDayPhase(data.schedule?.eventDate, new Date(nowMs)) === 'today');
  const pendingContestIds = $derived(new Set(data.submissions.map((s) => s.contestId)));
  const rows = $derived(
    stationHealth({
      codes: data.accessCodes,
      submissions: subs,
      contests: data.contests,
      pendingContestIds,
      schedule: data.schedule,
      isEventDay,
      nowMs,
      nowMin: data.clockMin,
    }),
  );
  const needsAction = $derived(rows.filter((r) => r.status === 'overdue' || r.status === 'quiet').length);

  // The review queue: how long has the oldest result been waiting for the tent?
  const oldestPending = $derived(
    data.submissions.length ? Math.min(...data.submissions.map((s) => s.clientCreatedAt || nowMs)) : null,
  );
  const queueWait = $derived(oldestPending != null ? nowMs - oldestPending : null);

  // Standings freshness (same test as the dashboard).
  const computedAt = $derived(data.standings?.computedAt ?? 0);
  const newestCommit = $derived(
    Math.max(0, ...data.contests.filter((c) => c.status === 'committed' && c.committedAt != null).map((c) => c.committedAt as number)),
  );
  const standingsStale = $derived(!!data.standings && newestCommit > computedAt + 1500);
  let recomputing = $state(false);
  async function doRecompute() {
    recomputing = true;
    try {
      await recomputeStandings();
      toast.success('Standings recomputed.');
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      recomputing = false;
    }
  }

  const STATUS_LABEL: Record<StationStatus, string> = {
    overdue: 'Overdue',
    quiet: 'Quiet',
    off: 'Off',
    expired: 'Expired',
    unused: 'Not used yet',
    ok: 'OK',
  };
  function ago(ms: number | null): string {
    if (ms == null) return 'never';
    const m = Math.floor((nowMs - ms) / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    return `${Math.floor(m / 60)}h ${m % 60}m ago`;
  }
  const eventLabel = (id: string) => data.events.find((e) => e.id === id)?.label ?? id;
  function contestShort(cid: string): string {
    const [y, ev, str] = cid.split('__');
    return `${y} ${eventLabel(ev ?? '')}${str ? ' ' + str : ''}`;
  }
</script>

<div class="page-head">
  <div>
    <h2>Tent health</h2>
    <div class="lede">
      Is every station sending results? Stations that need chasing come first. Times update every 15 seconds.
    </div>
  </div>
</div>

<div class="banner" aria-label="Results tent at a glance">
  <a class="tile" class:warn={queueWait != null && queueWait > 5 * 60_000} href="/queue">
    <span class="k">Review queue</span>
    <span class="v">{data.submissions.length} waiting</span>
    <span class="s">{queueWait != null ? `oldest ${formatDuration(queueWait)}` : 'nothing to review'}</span>
  </a>
  <div class="tile" class:warn={data.clarifying.length > 0}>
    <span class="k">Sent back to prefects</span>
    <span class="v">{data.clarifying.length}</span>
    <span class="s">{data.clarifying.length ? 'awaiting a resubmit' : 'none outstanding'}</span>
  </div>
  <div class="tile" class:warn={needsAction > 0}>
    <span class="k">Stations to chase</span>
    <span class="v">{needsAction}</span>
    <span class="s">{isEventDay ? `overdue, or quiet ${QUIET_MIN}+ min` : 'only checked on the event day'}</span>
  </div>
  <div class="tile fresh" class:warn={standingsStale}>
    <span class="k">Public standings</span>
    <span class="v">{!data.standings ? 'Not computed' : standingsStale ? 'Behind' : 'Up to date'}</span>
    <span class="s">
      {data.standings ? `recomputed ${ago(computedAt)}` : ''}
      <button class="btn btn-sm" class:btn-primary={standingsStale} disabled={recomputing} onclick={doRecompute}>
        {recomputing ? 'Recomputing…' : 'Recompute'}
      </button>
    </span>
  </div>
</div>

{#if !loaded}
  <div class="card"><div class="loading-state">Loading…</div></div>
{:else if !rows.length}
  <div class="card"><div class="empty-state">No station codes yet. Create them under <a href="/access">Access codes</a>.</div></div>
{:else}
  <div class="card table-card">
    <table class="data">
      <thead>
        <tr>
          <th scope="col">Station</th>
          <th scope="col">Status</th>
          <th scope="col">Last heard</th>
          <th scope="col" class="num">Results</th>
          <th scope="col" class="num">Phones</th>
          <th scope="col" title="How long results waited on the phone before reaching the server">Sync delay</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r.id)}
          <tr class="st-{r.status}" data-station={r.areaCode}>
            <th scope="row">
              <span class="area">{r.areaCode}</span>
              <span class="events">{r.eventScope.map(eventLabel).join(', ')}</span>
            </th>
            <td>
              <span class="status s-{r.status}">{STATUS_LABEL[r.status]}</span>
              <span class="reason">{r.reason}</span>
              {#if r.overdue.length}
                <span class="late">
                  {#each r.overdue.slice(0, 4) as o (o.contestId)}
                    <a href={`/contests?c=${encodeURIComponent(o.contestId)}`}>{contestShort(o.contestId)} · {o.minsLate} min late</a>
                  {/each}
                  {#if r.overdue.length > 4}<span>+{r.overdue.length - 4} more</span>{/if}
                </span>
              {/if}
            </td>
            <td>
              {ago(r.lastHeard)}
              {#if r.lastHeard}<span class="sub">{formatClock(new Date(r.lastHeard).getHours() * 60 + new Date(r.lastHeard).getMinutes())}</span>{/if}
            </td>
            <td class="num">{r.results}</td>
            <td class="num">{r.phones}{r.maxPhones ? ` / ${r.maxPhones}` : ''}</td>
            <td>
              {#if r.delayMedian != null}
                {formatDuration(r.delayMedian)} <span class="sub">typical · worst {formatDuration(r.delayWorst)}</span>
              {:else}
                <span class="sub">—</span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="muted foot">
    A long sync delay means a phone held results with no signal and sent them later. That is fine as long as they arrive.
    A station marked Quiet or Overdue may have a phone that has lost signal or run out of battery: send a runner.
  </p>
{/if}

<style>
  .banner { display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); margin-bottom: 1rem; }
  .tile {
    display: flex; flex-direction: column; gap: 0.15rem; padding: 0.8rem 1rem;
    background: var(--surface); border: 1px solid var(--border); border-left: 5px solid var(--up);
    border-radius: var(--r-md); color: var(--text); text-decoration: none;
  }
  a.tile:hover { border-color: var(--brand); }
  .tile.warn { border-left-color: var(--warn); background: var(--warn-soft); }
  .tile .k { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); }
  .tile .v { font-size: 1.35rem; font-weight: 800; font-variant-numeric: lining-nums tabular-nums; }
  .tile .s { font-size: 0.8rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .btn-sm { min-height: 32px; padding: 0.2rem 0.7rem; font-size: 0.8rem; }

  .table-card { padding: 0; overflow-x: auto; }
  table.data th[scope='row'] {
    text-align: left; font-weight: 400; font-size: inherit; text-transform: none; letter-spacing: normal;
    color: var(--text); background: transparent; border-bottom: 1px solid var(--border);
  }
  table.data tr:last-child th[scope='row'] { border-bottom: 0; }
  .area { display: block; font-weight: 800; }
  .events, .sub, .reason { display: block; font-size: 0.78rem; color: var(--text-muted); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .status {
    display: inline-block; font-size: 0.75rem; font-weight: 800; padding: 0.1rem 0.55rem;
    border-radius: var(--r-pill); border: 1px solid transparent;
  }
  .s-ok { background: var(--up-soft); color: var(--up-text, var(--up)); }
  .s-overdue { background: var(--danger-soft); color: var(--danger); border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
  .s-quiet { background: var(--warn-soft); color: var(--warn); border-color: color-mix(in srgb, var(--warn) 35%, transparent); }
  .s-off, .s-expired, .s-unused { background: var(--surface-3); color: var(--text-muted); }
  tr.st-overdue { box-shadow: inset 4px 0 0 var(--danger); }
  tr.st-quiet { box-shadow: inset 4px 0 0 var(--warn); }
  tr.st-off, tr.st-expired { opacity: 0.75; }
  .late { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.3rem; }
  .late a, .late span {
    font-size: 0.75rem; font-weight: 700; padding: 0.1rem 0.45rem; border-radius: var(--r-sm);
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text); text-decoration: none;
  }
  .foot { font-size: 0.82rem; margin-top: 0.75rem; }
  @media (forced-colors: active) {
    .status { border-color: CanvasText; }
  }
</style>
