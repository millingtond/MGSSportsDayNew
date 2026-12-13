<script lang="ts">
  import { onMount } from 'svelte';
  import { data } from '$lib/data.svelte';
  import { commitContest, requestClarification, recordEntry, deleteSubmission } from '$lib/api';
  import { toast, errMessage } from '$lib/toast.svelte';
  import { confirm, confirmState, confirmWithReason, confirmWithText } from '$lib/confirm.svelte';
  import { contestLabel, parseContestId, placementsEqual, formsForYear, formatDateTime, evaluateRecord, formLabel } from '$lib/helpers';
  import { parseMark, formatMark, validateMarkInput, markPlaceholder, markFormatHint, markInputMode, checkMark, looksLikeMinutes } from '@mgs/ui';
  import FormChip from '$lib/components/FormChip.svelte';
  import FinishingOrderEditor from '$lib/components/FinishingOrderEditor.svelte';
  import BroadcastControl from '$lib/components/BroadcastControl.svelte';
  import Modal from '$lib/components/Modal.svelte';
  import { claim, useOthers, presenceText } from '$lib/presence.svelte';
  import type { Submission, Placement } from '@mgs/config-types';

  type Flag = 'clean' | 'duplicate' | 'conflict' | 'partial';

  interface Group {
    contestId: string;
    year: string;
    label: string;
    subs: Submission[];
    flag: Flag;
    expectedForms: number;
  }

  const flagMeta: Record<Flag, { dot: string; label: string; cls: string }> = {
    clean: { dot: '🟢', label: 'Clean', cls: 'clean' },
    duplicate: { dot: '🟡', label: 'Agree', cls: 'duplicate' },
    conflict: { dot: '🔴', label: 'Conflict', cls: 'conflict' },
    partial: { dot: '🟠', label: 'Partial', cls: 'partial' },
  };

  const groups = $derived.by<Group[]>(() => {
    const byContest = new Map<string, Submission[]>();
    for (const s of data.submissions) {
      if (!byContest.has(s.contestId)) byContest.set(s.contestId, []);
      byContest.get(s.contestId)!.push(s);
    }
    const out: Group[] = [];
    for (const [contestId, subs] of byContest) {
      subs.sort((a, b) => a.clientCreatedAt - b.clientCreatedAt);
      const { year } = parseContestId(contestId);
      const contest = data.contests.find((c) => c.id === contestId);
      const expectedForms = formsForYear(data.forms, year).length || 8;
      const maxFilled = Math.max(...subs.map((s) => s.placements.length), 0);

      let flag: Flag;
      if (subs.length >= 2) {
        const first = subs[0]!.placements;
        const allAgree = subs.every((s) => placementsEqual(s.placements, first));
        flag = allAgree ? 'duplicate' : 'conflict';
      } else {
        flag = maxFilled > 0 && maxFilled < expectedForms ? 'partial' : 'clean';
      }
      out.push({
        contestId,
        year,
        label: contestLabel(contest ?? parseContestId(contestId), data.events),
        subs,
        flag,
        expectedForms,
      });
    }
    // Order: conflicts first (need attention), then partial, duplicate, clean; then by label.
    const rank: Record<Flag, number> = { conflict: 0, partial: 1, duplicate: 2, clean: 3 };
    return out.sort((a, b) => rank[a.flag] - rank[b.flag] || a.label.localeCompare(b.label));
  });

  // Groups that are safe to bulk-commit: a single clean submission, or several that agree.
  const agreedGroups = $derived(groups.filter((g) => g.flag === 'clean' || g.flag === 'duplicate'));

  let busyId = $state<string | null>(null);
  let bulkBusy = $state(false);
  let acting = $state(false);
  let showHelp = $state(false);

  // Focus is anchored to a contest ID (stable), never a positional index — so a reorder
  // or a removed group can never silently retarget a keyboard commit at the wrong contest.
  let focusedContestId = $state<string | null>(null);
  const focused = $derived(groups.find((g) => g.contestId === focusedContestId) ?? groups[0] ?? null);
  const focusIndex = $derived(focused ? groups.indexOf(focused) : 0);

  // Keep focus pointing at a real group as the list changes.
  $effect(() => {
    if (groups.length && (!focusedContestId || !groups.some((g) => g.contestId === focusedContestId))) {
      focusedContestId = groups[0]!.contestId;
    }
  });
  $effect(() => {
    focusIndex;
    document.getElementById(`grp-${focusIndex}`)?.scrollIntoView({ block: 'nearest' });
  });

  /** Per-position diff for a conflict group: which forms each submission put where. */
  function conflictDiff(subs: Submission[]) {
    const maxPos = Math.max(0, ...subs.flatMap((s) => s.placements.map((p) => p.position)));
    const rows: { position: number; cells: { subId: string; formId: string | null }[]; differs: boolean }[] = [];
    for (let pos = 1; pos <= maxPos; pos++) {
      const cells = subs.map((s) => ({ subId: s.id, formId: s.placements.find((p) => p.position === pos)?.formId ?? null }));
      const differs = new Set(cells.map((c) => c.formId ?? '∅')).size > 1;
      rows.push({ position: pos, cells, differs });
    }
    return rows;
  }

  async function commitSubmission(g: Group, sub: Submission, silent = false): Promise<boolean> {
    // Tell the other tent laptops this result is being committed, and warn if one of them is
    // already in the middle of it.
    const release = silent ? () => {} : claim(g.contestId, 'committing');
    try {
      if (!silent) {
        const busyElsewhere = presenceText(useOthers(g.contestId));
        const ok = await confirm({
          title: 'Commit result?',
          message: `${busyElsewhere ? `⚠ ${busyElsewhere} right now. ` : ''}Commit the finishing order for ${g.label}. This scores the contest and updates the public standings.`,
          confirmLabel: 'Commit',
        });
        if (!ok) return false;
      }
      return await commitNow(g, sub, silent);
    } finally {
      release();
    }
  }

  async function commitNow(g: Group, sub: Submission, silent: boolean): Promise<boolean> {
    busyId = g.contestId;
    try {
      // Send the version the operator is looking at, so the Cloud Function's optimistic-
      // concurrency guard rejects a commit if another tent laptop changed this contest first.
      // An outstanding contest has no version yet (undefined) — leave it unset so the first
      // commit still passes; once committed the version is real and guards every correction.
      const expectedVersion = data.contests.find((c) => c.id === g.contestId)?.version;
      await commitContest({ contestId: g.contestId, placements: sub.placements, expectedVersion });
      await recordWinnerMark(sub, silent);
      if (!silent) toast.success(`Committed ${g.label}.`);
      return true;
    } catch (e) {
      toast.error(`${g.label}: ${errMessage(e)}`);
      return false;
    } finally {
      busyId = null;
    }
  }

  // Persist the prefect's winning mark as this year's best for the event (same keepBest path the
  // amend/contest editors use) so it shows on the scoreboard's Events page and awards any record
  // bonus. recordEntry skips the recompute when the mark isn't a new best, so a plain commit stays
  // cheap. An implausible typo is never recorded.
  async function recordWinnerMark(sub: Submission, silent: boolean): Promise<void> {
    if (sub.winnerMark == null) return;
    const rec = data.records.find((r) => r.id === `${sub.year}__${sub.event}`);
    const winnerId = [...sub.placements].sort((a, b) => a.position - b.position)[0]?.formId;
    if (!rec || !winnerId) return;
    const ev = data.events.find((e) => e.id === sub.event);
    if (ev && checkMark(ev.id, rec.units, sub.winnerMark).level === 'impossible') {
      // Always surface a dropped mark — even in a silent bulk commit — with the event named, so a
      // fat-fingered time isn't lost without a trace (the result itself still commits fine).
      toast.error(`${sub.year} ${ev.label}: committed, but ${formatMark(sub.winnerMark, rec.units)} wasn't recorded as the mark — it looks impossible.`);
      return;
    }
    try {
      const rr = await recordEntry(rec.id, sub.winnerMark, winnerId, true);
      if (!silent && rr.kind !== 'none') {
        const evLabel = ev?.label ?? sub.event;
        const who = formLabel(winnerId, data.forms);
        if (rr.kind === 'beat') toast.success(`🔥 New ${evLabel} record — ${who} ${formatMark(sub.winnerMark, rec.units)}!`);
        else toast.success(`🟰 ${evLabel} record equalled by ${who}.`);
      }
    } catch {
      /* result already committed; the record mark just didn't take — non-fatal */
    }
  }

  // --- amend: edit a prefect's order + winning mark, then commit the corrected version ----------
  let amendSub = $state<Submission | null>(null);
  let amendPlacements = $state<Placement[]>([]);
  // The prefect's winning time/distance, editable before committing. Kept as a string so a
  // half-typed value never coerces to NaN; parsed defensively at read time (as the entry app does).
  let amendMark = $state('');
  // The form the pre-filled mark was recorded against (the prefect's original 1st place). If the
  // operator reorders the finish so someone else is now 1st, we flag that the mark still belongs
  // to the old winner — so a corrected order can't silently credit the wrong form's time/distance.
  let amendMarkForm = $state<string | null>(null);
  const amendForms = $derived(amendSub ? formsForYear(data.forms, amendSub.year) : []);
  const amendLabel = $derived(amendSub ? contestLabel(parseContestId(amendSub.contestId), data.events) : '');
  const amendEvent = $derived.by(() => {
    const sub = amendSub;
    return sub ? (data.events.find((e) => e.id === sub.event) ?? null) : null;
  });
  const amendRecord = $derived.by(() => {
    const sub = amendSub;
    return sub ? (data.records.find((r) => r.id === `${sub.year}__${sub.event}`) ?? null) : null;
  });
  // The mark is credited to whoever the (possibly reordered) finishing order now has in 1st.
  const amendWinnerId = $derived([...amendPlacements].sort((a, b) => a.position - b.position)[0]?.formId ?? null);
  // True once the operator has reordered the finish so 1st place is no longer the form the
  // prefect's mark was recorded against — the mark now needs re-checking before it's credited.
  const amendMarkMoved = $derived(
    !!amendMarkForm && String(amendMark ?? '').trim() !== '' && amendWinnerId !== amendMarkForm,
  );
  // The winner's name lives on the 1st-place placement (athleteName), so it travels with the
  // form on a reorder and persists onto the committed contest.
  const amendWinnerName = $derived(amendPlacements.find((p) => p.formId === amendWinnerId)?.athleteName ?? '');
  function setAmendWinnerName(name: string) {
    const id = amendWinnerId;
    if (!id) return;
    // Don't trim while typing — that would swallow the space between first and last name. Only cap
    // the length; the server (validatePlacements) trims and drops a blank name on commit.
    const value = name.slice(0, 60);
    amendPlacements = amendPlacements.map((p) => (p.formId === id ? { ...p, athleteName: value || undefined } : p));
  }
  // Parsed mark (accepts mm:ss for track times); null while blank or unparseable.
  const amendMarkValue = $derived(amendEvent ? parseMark(amendMark, amendEvent.recordUnits, looksLikeMinutes(amendEvent.id)) : null);
  const amendMarkKind = $derived.by((): 'none' | 'equal' | 'beat' => {
    if (amendMarkValue === null || !amendRecord) return 'none';
    return evaluateRecord({ units: amendRecord.units, standingScore: amendRecord.standingScore, currentScore: amendMarkValue });
  });
  // Plausibility of the typed mark (catches a 2-second 800m, a 500m javelin, an unparseable value).
  const amendMarkCheck = $derived(
    amendEvent ? validateMarkInput(amendEvent.id, amendMark, amendEvent.recordUnits) : { level: 'ok' as const, message: '', value: null, empty: true },
  );

  // While the amend dialog is open, the other laptops see "… is amending this".
  $effect(() => {
    const cid = amendSub?.contestId;
    if (!cid) return;
    return claim(cid, 'amending');
  });

  function openAmend(sub: Submission) {
    amendSub = sub;
    amendPlacements = sub.placements.map((p) => ({ ...p }));
    amendMark = sub.winnerMark != null ? String(sub.winnerMark) : '';
    amendMarkForm = sub.winnerMark != null ? ([...sub.placements].sort((a, b) => a.position - b.position)[0]?.formId ?? null) : null;
  }
  function closeAmend() {
    amendSub = null;
    amendPlacements = [];
    amendMark = '';
    amendMarkForm = null;
  }
  async function commitAmend() {
    const sub = amendSub;
    if (!sub) return;
    if (amendPlacements.length === 0) {
      toast.error('Add at least one form to the finishing order.');
      return;
    }
    // Capture mark context up front — closeAmend() clears amendSub, which these derive from.
    const placements = amendPlacements.map((p) => ({ ...p }));
    const rec = amendRecord;
    const winnerId = amendWinnerId;
    const markUnits = rec?.units ?? amendEvent?.recordUnits ?? 'second';
    const evLabel = amendEvent?.label ?? sub.event;
    const label = amendLabel;
    const markNum = amendMarkValue; // already parsed (mm:ss aware); null if blank/unparseable
    const markImpossible = amendMarkCheck.level === 'impossible';
    busyId = sub.contestId;
    try {
      const expectedVersion = data.contests.find((c) => c.id === sub.contestId)?.version;
      await commitContest({
        contestId: sub.contestId,
        placements,
        expectedVersion,
        reason: `Amended ${sub.attribution?.prefectName || 'prefect'}'s submission before committing`,
      });
      toast.success(`Committed amended ${label}.`);

      // Persist the (possibly edited) winning mark as this year's best. recordEntry updates the
      // record doc shown on the Records page and recomputes standings, so the beat/equal bonus is
      // added to the winning form's score automatically. keepBest never lets a slower string
      // overwrite a faster mark; the impossible-typo guard mirrors the contest editor.
      if (markNum !== null && rec && winnerId) {
        if (markImpossible) {
          toast.error(`Committed, but ${formatMark(markNum, markUnits)} wasn't recorded as a record — it looks impossible. Re-open the contest to enter a corrected mark.`);
        } else {
          try {
            const rr = await recordEntry(rec.id, markNum, winnerId, true);
            if (rr.kind === 'beat') toast.success(`🔥 New ${evLabel} record — ${formLabel(winnerId, data.forms)} ${formatMark(markNum, markUnits)}!`);
            else if (rr.kind === 'equal') toast.success(`🟰 ${evLabel} record equalled by ${formLabel(winnerId, data.forms)}.`);
          } catch (recErr) {
            toast.error(`Result committed, but the record mark didn't save: ${errMessage(recErr)}`);
          }
        }
      }
      closeAmend();
    } catch (e) {
      toast.error(`${amendLabel}: ${errMessage(e)}`);
    } finally {
      busyId = null;
    }
  }

  // --- send back to the prefect for clarification --------------------------------
  async function sendBack(g: Group, sub: Submission) {
    const release = claim(g.contestId, 'sending back');
    try {
      return await sendBackNow(g, sub);
    } finally {
      release();
    }
  }
  async function sendBackNow(g: Group, sub: Submission) {
    const who = sub.attribution?.prefectName || 'the prefect';
    const message = await confirmWithReason({
      title: 'Send back for clarification',
      message: `Ask ${who} to re-check ${g.label}. Your question appears on their phone; the result returns here once they resubmit.`,
      confirmLabel: 'Send back',
      reasonLabel: 'Question for the prefect',
    });
    if (message === null) return;
    acting = true;
    try {
      await requestClarification(sub.id, message);
      toast.success(`Sent back to ${who} for clarification.`);
    } catch (e) {
      toast.error(`${g.label}: ${errMessage(e)}`);
    } finally {
      acting = false;
    }
  }

  // --- delete a submission (e.g. a test entry) — gated behind typing DELETE -------
  async function deleteSub(g: Group, sub: Submission) {
    const who = sub.attribution?.prefectName || 'a prefect';
    const ok = await confirmWithText(
      {
        title: 'Delete this submission?',
        message: `Permanently remove ${who}'s submission for ${g.label}. Use this only to clear test entries — it cannot be undone, though the deletion is recorded in the audit log.`,
        confirmLabel: 'Delete submission',
        danger: true,
        textLabel: 'Type DELETE to confirm',
      },
      'DELETE',
    );
    if (!ok) return;
    acting = true;
    busyId = g.contestId;
    try {
      await deleteSubmission(sub.id, `Deleted ${who}'s submission for ${g.label}`);
      toast.success(`Deleted the submission for ${g.label}.`);
    } catch (e) {
      toast.error(`${g.label}: ${errMessage(e)}`);
    } finally {
      acting = false;
      busyId = null;
    }
  }

  async function commitAllClean() {
    if (agreedGroups.length === 0) return;
    const ok = await confirm({
      title: `Commit ${agreedGroups.length} agreed result${agreedGroups.length === 1 ? '' : 's'}?`,
      message: 'Commits every group where the only submission, or all submissions, agree. Conflicts and partials are left for you to review.',
      confirmLabel: `Commit ${agreedGroups.length}`,
    });
    if (!ok) return;
    bulkBusy = true;
    let done = 0;
    let failed = 0;
    const targets = [...agreedGroups];
    for (const g of targets) {
      const success = await commitSubmission(g, g.subs[0]!, true);
      success ? done++ : failed++;
    }
    bulkBusy = false;
    if (failed === 0) toast.success(`Committed all ${done} agreed result${done === 1 ? '' : 's'}.`);
    else toast.error(`Committed ${done} of ${targets.length}; ${failed} failed (see messages above).`);
  }

  // --- keyboard-driven triage ---------------------------------------------------
  async function kbCommit(g: Group, sub: Submission) {
    if (acting || busyId || bulkBusy) return;
    // Pre-pick the next contest so focus lands on the following race once this one drops out.
    const i = groups.findIndex((x) => x.contestId === g.contestId);
    const nextId = groups[i + 1]?.contestId ?? groups[i - 1]?.contestId ?? null;
    acting = true;
    try {
      const ok = await commitSubmission(g, sub);
      if (ok && nextId) focusedContestId = nextId;
    } finally {
      acting = false;
    }
  }
  async function kbAll() {
    if (acting || bulkBusy) return;
    acting = true;
    try {
      await commitAllClean();
    } finally {
      acting = false;
    }
  }

  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (confirmState.active) return; // a dialog owns the keyboard while it is open
    if (e.key === 'Escape') {
      showHelp = false;
      return;
    }
    if (e.key === '?') {
      showHelp = !showHelp;
      return;
    }
    if (showHelp || !groups.length) return; // help overlay open → only ?/Esc act
    const g = focused;
    if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusedContestId = groups[Math.min(groups.length - 1, focusIndex + 1)]!.contestId;
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusedContestId = groups[Math.max(0, focusIndex - 1)]!.contestId;
    } else if (e.key === 'Enter') {
      if (g && g.flag !== 'conflict') {
        e.preventDefault();
        void kbCommit(g, g.subs[0]!);
      }
    } else if (/^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (g && g.flag === 'conflict' && g.subs[idx]) {
        e.preventDefault();
        void kbCommit(g, g.subs[idx]!);
      }
    } else if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      void kbAll();
    }
  }

  onMount(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function placementRows(p: Placement[]) {
    return [...p].sort((a, b) => a.position - b.position);
  }
</script>

<div class="page-head">
  <div>
    <h2>Review Queue</h2>
    <div class="lede">{data.submissions.length} pending submission{data.submissions.length === 1 ? '' : 's'} across {groups.length} contest{groups.length === 1 ? '' : 's'}.</div>
  </div>
  <div class="actions">
    <button class="btn btn-primary" disabled={bulkBusy || agreedGroups.length === 0} onclick={commitAllClean}>
      {bulkBusy ? 'Committing…' : `Commit all agreed (${agreedGroups.length})`}
    </button>
  </div>
</div>

<BroadcastControl />

{#if groups.length}
  <div class="kbd-hint">
    <kbd>J</kbd><kbd>K</kbd> move · <kbd>Enter</kbd> commit · <kbd>1</kbd>/<kbd>2</kbd> pick side · <kbd>C</kbd> commit all · <kbd>?</kbd> help
  </div>
{/if}

{#if groups.length === 0}
  <div class="card"><div class="empty-state">🎉 The review queue is clear. New submissions appear here automatically.</div></div>
{:else}
  <div class="groups">
    {#each groups as g, i (g.contestId)}
      <section id="grp-{i}" class="card group {flagMeta[g.flag].cls}" class:focused={i === focusIndex}>
        <header class="g-head">
          <div>
            <div class="g-title">{g.label}</div>
            <div class="g-meta">
              {g.subs.length} submission{g.subs.length === 1 ? '' : 's'}
            </div>
          </div>
          <span class="flag {flagMeta[g.flag].cls}">{flagMeta[g.flag].dot} {flagMeta[g.flag].label}</span>
        </header>
        {#if useOthers(g.contestId).length}
          <p class="presence" role="status">👀 {presenceText(useOthers(g.contestId))} on another laptop.</p>
        {/if}

        {#if g.flag === 'conflict'}
          <p class="conflict-note">⚠ Submissions disagree. Differing positions are highlighted below — pick the correct submission to commit.</p>
          <div class="diff" style="--cols:{g.subs.length}">
            <div class="diff-row diff-head">
              <span class="dp">#</span>
              {#each g.subs as sub, si (sub.id)}
                <span class="dc">{sub.attribution?.prefectName || `Sub ${si + 1}`}</span>
              {/each}
            </div>
            {#each conflictDiff(g.subs) as row (row.position)}
              <div class="diff-row" class:differs={row.differs}>
                <span class="dp num">{row.position}</span>
                {#each row.cells as cell (cell.subId)}
                  <span class="dc">
                    {#if cell.formId}<FormChip formId={cell.formId} forms={data.forms} />{:else}<span class="dash">—</span>{/if}
                  </span>
                {/each}
              </div>
            {/each}
          </div>
        {/if}

        <div class="subs" class:side-by-side={g.subs.length > 1}>
          {#each g.subs as sub, si (sub.id)}
            <div class="sub-card">
              <div class="sub-head">
                <span class="who">
                  {#if g.subs.length > 1}<span class="side-n">{si + 1}</span>{/if}
                  {sub.attribution?.prefectName || 'Unknown'} <span class="muted">· {sub.attribution?.areaCode || '—'}</span>
                </span>
                <span class="ts faint">{formatDateTime(sub.clientCreatedAt)}</span>
              </div>
              {#if sub.placements.length < g.expectedForms}
                <div class="partial-tag">🟠 {sub.placements.length} of {g.expectedForms} forms</div>
              {/if}
              {#if sub.note}
                <div class="note-tag">📝 {sub.note}</div>
              {/if}
              <ol class="order">
                {#each placementRows(sub.placements) as p (p.formId)}
                  <li>
                    <span class="pos num">{p.position}</span>
                    <FormChip formId={p.formId} forms={data.forms} />
                    {#if p.athleteName}<span class="ath">{p.athleteName}</span>{/if}
                    {#if p.mark != null}<span class="pmark">{formatMark(p.mark, data.events.find((e) => e.id === sub.event)?.recordUnits ?? 'metre')}</span>{/if}
                  </li>
                {/each}
              </ol>
              {#if sub.winnerMark != null}
                {@const rec = data.records.find((r) => r.id === `${sub.year}__${sub.event}`)}
                {@const units = rec?.units ?? data.events.find((e) => e.id === sub.event)?.recordUnits ?? 'second'}
                {@const kind = rec && rec.standingScore != null ? evaluateRecord({ units: rec.units, standingScore: rec.standingScore, currentScore: sub.winnerMark }) : 'none'}
                <div class="mark-tag">
                  🏅 Winning mark: <b>{formatMark(sub.winnerMark, units)}</b>
                  {#if kind === 'beat'}<span class="rec-badge beat">🔥 Beats {formatMark(rec?.standingScore, units)}</span>
                  {:else if kind === 'equal'}<span class="rec-badge equal">🟰 Equals {formatMark(rec?.standingScore, units)}</span>{/if}
                </div>
              {/if}
              <div class="sub-actions">
                <button
                  class="btn btn-primary commit-btn"
                  disabled={bulkBusy || busyId === g.contestId}
                  onclick={() => commitSubmission(g, sub)}
                >
                  {busyId === g.contestId ? 'Committing…' : g.subs.length > 1 ? `Commit #${si + 1}` : 'Commit'}
                </button>
                <button
                  class="btn"
                  disabled={bulkBusy || busyId === g.contestId}
                  title="Edit this finishing order, then commit the corrected version"
                  onclick={() => openAmend(sub)}
                >✎ Amend</button>
                <button
                  class="btn btn-ghost"
                  disabled={bulkBusy || acting || busyId === g.contestId}
                  title="Send this back to the prefect with a question"
                  onclick={() => sendBack(g, sub)}
                >↩ Send back</button>
                <button
                  class="btn btn-ghost del-btn"
                  disabled={bulkBusy || acting || busyId === g.contestId}
                  title="Delete this submission (for clearing test entries)"
                  onclick={() => deleteSub(g, sub)}
                >🗑 Delete</button>
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/each}
  </div>
{/if}

{#if data.clarifying.length}
  <section class="card awaiting">
    <header class="aw-head">
      <div class="aw-title">↩ Awaiting prefect clarification</div>
      <span class="aw-count">{data.clarifying.length}</span>
    </header>
    <p class="aw-lede">Sent back to the prefect with a question. Each returns to the queue above once they resubmit.</p>
    <ul class="aw-list">
      {#each data.clarifying as sub (sub.id)}
        <li class="aw-row">
          <div class="aw-main">
            <span class="aw-lab">{contestLabel(parseContestId(sub.contestId), data.events)}</span>
            <span class="aw-who">{sub.attribution?.prefectName || 'Unknown'} · {sub.attribution?.areaCode || '—'}</span>
          </div>
          {#if sub.clarification?.message}<div class="aw-msg">“{sub.clarification.message}”</div>{/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

{#if amendSub}
  <Modal open={!!amendSub} title="Amend then commit — {amendLabel}" onclose={closeAmend} wide>
    <p class="amend-note">
      Edit the finishing order {amendSub.attribution?.prefectName ? `${amendSub.attribution.prefectName} submitted` : 'submitted'}, then commit the corrected version.
      The amendment is recorded in the audit log.
    </p>
    <FinishingOrderEditor forms={amendForms} bind:placements={amendPlacements} />
    {#if amendWinnerId}
      <div class="amend-mark winner-name">
        <div class="am-head">
          🏅 Winner's name
          <span class="muted">— the student who came 1st, shown to the results tent</span>
        </div>
        <div class="am-row">
          <input
            type="text"
            autocomplete="off"
            autocapitalize="words"
            placeholder="e.g. Aisha Patel"
            value={amendWinnerName}
            oninput={(e) => setAmendWinnerName(e.currentTarget.value)}
            aria-label="Winner's name"
          />
          <span class="am-for">→ <FormChip formId={amendWinnerId} forms={data.forms} /></span>
        </div>
        <p class="wn-note">If you reorder the finish, the name stays with this form — re-check it before committing.</p>
      </div>
    {/if}
    {#if amendRecord}
      <div class="amend-mark">
        <div class="am-head">
          🏅 Winning {amendRecord.units === 'metre' ? 'distance' : 'time'}
          <span class="muted">— {amendSub.attribution?.prefectName || 'the prefect'}'s mark, editable · saved for record-checking</span>
        </div>
        <p class="am-format">{markFormatHint(amendEvent?.id ?? '', amendRecord.units)}</p>
        <p class="am-standing">
          {amendEvent?.label ?? amendSub.event} record:
          {#if amendRecord.standingScore != null}<b>{formatMark(amendRecord.standingScore, amendRecord.units)}</b>{#if amendRecord.standingHolder}<span class="muted"> · {amendRecord.standingHolder}</span>{/if}{:else}<span class="muted">none set</span>{/if}
          <span class="muted"> · {amendRecord.units === 'second' ? 'lower is faster' : 'higher is further'}</span>
        </p>
        <div class="am-row">
          <input
            type="text"
            inputmode={markInputMode(amendEvent?.id ?? '', amendRecord.units)}
            bind:value={amendMark}
            placeholder={markPlaceholder(amendEvent?.id ?? '', amendRecord.units)}
            aria-label="Winning mark"
          />
          {#if amendWinnerId}<span class="am-for">→ <FormChip formId={amendWinnerId} forms={data.forms} /></span>{/if}
          {#if amendMarkKind === 'beat'}<span class="rec-badge beat">🔥 New record!</span>{:else if amendMarkKind === 'equal'}<span class="rec-badge equal">🟰 Equals record</span>{/if}
        </div>
        {#if amendMarkCheck.level !== 'ok'}
          <p class="am-check {amendMarkCheck.level}">{amendMarkCheck.level === 'unusual' ? '⚠️' : '🚫'} {amendMarkCheck.message}</p>
        {/if}
        {#if amendMarkMoved}
          <p class="am-check moved">
            ⚠️ You changed who finished 1st. This mark was entered for
            <b>{formLabel(amendMarkForm ?? '', data.forms)}</b> — it will now be recorded for
            <b>{formLabel(amendWinnerId ?? '', data.forms)}</b>. Re-check it before committing.
          </p>
        {/if}
      </div>
    {/if}
    {#snippet footer()}
      <button class="btn" disabled={busyId === amendSub?.contestId} onclick={closeAmend}>Cancel</button>
      <button class="btn btn-primary" disabled={busyId === amendSub?.contestId || amendPlacements.length === 0} onclick={commitAmend}>
        {busyId === amendSub?.contestId ? 'Committing…' : 'Commit amended'}
      </button>
    {/snippet}
  </Modal>
{/if}

{#if showHelp}
  <button class="help-scrim" aria-label="Close help" onclick={() => (showHelp = false)}></button>
  <div class="help-card card" role="dialog" aria-label="Keyboard shortcuts">
    <h3>Keyboard shortcuts</h3>
    <dl>
      <dt><kbd>J</kbd> / <kbd>K</kbd></dt><dd>Move focus down / up</dd>
      <dt><kbd>Enter</kbd></dt><dd>Commit the focused clean / agreed / partial result</dd>
      <dt><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></dt><dd>On a conflict, commit that submission</dd>
      <dt><kbd>C</kbd></dt><dd>Commit all agreed results</dd>
      <dt><kbd>?</kbd></dt><dd>Toggle this help · <kbd>Esc</kbd> to close</dd>
    </dl>
  </div>
{/if}

<style>
  .kbd-hint { font-size: 0.8rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap; }
  kbd {
    font-family: var(--font-mono); font-size: 0.72rem; font-weight: 700;
    background: var(--surface-3); border: 1px solid var(--border-strong); border-bottom-width: 2px;
    border-radius: 5px; padding: 0.05rem 0.35rem; color: var(--text);
  }
  .groups { display: flex; flex-direction: column; gap: 1rem; }
  .group { padding: 1rem 1.1rem; display: flex; flex-direction: column; gap: 0.8rem; border-left: 4px solid var(--border); scroll-margin-top: 5rem; }
  .group.clean { border-left-color: var(--up); }
  .group.duplicate { border-left-color: var(--gold); }
  .group.conflict { border-left-color: var(--down); }
  .group.partial { border-left-color: var(--warn); }
  .group.focused { box-shadow: 0 0 0 2px var(--brand), var(--shadow); }
  .g-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .g-title { font-weight: 800; font-size: 1.02rem; }
  .g-meta { font-size: 0.82rem; color: var(--text-muted); margin-top: 0.15rem; }
  .flag { font-size: 0.78rem; font-weight: 800; padding: 0.25rem 0.6rem; border-radius: var(--r-pill); white-space: nowrap; }
  .flag.clean { background: var(--up-soft); color: var(--up); }
  .flag.duplicate { background: var(--gold-soft); color: var(--gold-text); }
  .flag.conflict { background: var(--down-soft); color: var(--down); }
  .flag.partial { background: var(--warn-soft); color: var(--warn); }
  .conflict-note { font-size: 0.85rem; color: var(--down); background: var(--down-soft); padding: 0.5rem 0.7rem; border-radius: var(--r-md); }

  /* conflict diff table */
  .diff { display: flex; flex-direction: column; gap: 0.15rem; border: 1px solid var(--border); border-radius: var(--r-md); overflow: hidden; }
  .diff-row { display: grid; grid-template-columns: 2rem repeat(var(--cols), 1fr); align-items: center; gap: 0.5rem; padding: 0.3rem 0.6rem; }
  .diff-head { background: var(--surface-3); font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); }
  .diff-row.differs { background: var(--down-soft); }
  .diff .dp { text-align: center; font-weight: 800; color: var(--text-muted); }
  .diff .dc { min-width: 0; }
  .diff .dash { color: var(--text-faint); }

  .subs { display: grid; gap: 0.8rem; }
  .subs.side-by-side { grid-template-columns: 1fr; }
  @media (min-width: 720px) { .subs.side-by-side { grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); } }
  .sub-card { border: 1px solid var(--border); border-radius: var(--r-md); padding: 0.7rem 0.8rem; display: flex; flex-direction: column; gap: 0.55rem; background: var(--surface-2); }
  .sub-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; font-size: 0.82rem; }
  .who { font-weight: 700; display: inline-flex; align-items: center; gap: 0.35rem; }
  .side-n { display: inline-grid; place-items: center; width: 1.4rem; height: 1.4rem; border-radius: 50%; background: var(--brand-soft); color: var(--brand-strong); font-weight: 800; font-size: 0.78rem; }
  .ts { font-size: 0.74rem; }
  .partial-tag { font-size: 0.76rem; font-weight: 700; color: var(--warn); }
  .note-tag { font-size: 0.78rem; color: var(--text-muted); }
  .order { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.25rem; }
  .order li { display: flex; align-items: center; gap: 0.55rem; }
  .order .pos { width: 1.4rem; text-align: center; font-weight: 800; color: var(--text-muted); }
  .order .ath { font-size: 0.82rem; color: var(--text-muted); font-weight: 600; }
  .mark-tag { font-size: 0.82rem; font-weight: 600; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
  .rec-badge { font-size: 0.72rem; font-weight: 800; padding: 0.15rem 0.5rem; border-radius: var(--r-pill); white-space: nowrap; }
  .rec-badge.beat { background: var(--gold); color: var(--on-gold); }
  .rec-badge.equal { background: var(--brand-soft); color: var(--brand-strong); }

  /* per-submission actions: commit (primary) + amend + send-back + delete */
  .sub-actions { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .sub-actions .commit-btn { flex: 1 1 auto; }
  .sub-actions .btn { min-height: 38px; }
  .sub-actions .del-btn { color: var(--down); }
  .sub-actions .del-btn:hover:not(:disabled) { background: var(--down-soft); }

  /* amend modal note */
  .amend-note { font-size: 0.86rem; color: var(--text-muted); margin: 0; }

  /* amend modal: editable winning mark (mirrors the contest editor's record-mark block) */
  .amend-mark {
    margin-top: 1rem; border: 1px solid color-mix(in srgb, var(--gold) 35%, var(--border)); border-radius: var(--r-md);
    padding: 0.7rem 0.85rem; background: color-mix(in srgb, var(--gold-soft) 35%, var(--surface));
    display: flex; flex-direction: column; gap: 0.45rem;
  }
  .am-head { font-weight: 700; font-size: 0.92rem; }
  .am-head .muted { font-weight: 400; }
  .am-standing { font-size: 0.86rem; margin: 0; }
  .am-row { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
  .am-row input {
    width: 9rem; font: inherit; padding: 0.5rem 0.6rem; border: 1px solid var(--border-strong);
    border-radius: var(--r-sm); background: var(--surface); color: var(--text); min-height: 38px;
  }
  .am-row input:focus-visible { outline: none; border-color: var(--brand); box-shadow: var(--shadow-glow); }
  .winner-name .am-row input { width: min(16rem, 100%); }
  .am-format { font-size: 0.8rem; color: var(--text-muted); font-weight: 600; margin: 0; }
  .am-for { display: inline-flex; align-items: center; gap: 0.3rem; }
  .wn-note { font-size: 0.76rem; color: var(--text-muted); margin: 0; }
  .am-check { font-size: 0.82rem; font-weight: 700; margin: 0; padding: 0.35rem 0.6rem; border-radius: var(--r-sm); }
  .am-check.unusual { background: var(--warn-soft); color: var(--warn); }
  .am-check.impossible, .am-check.invalid { background: var(--down-soft); color: var(--down); }
  .am-check.moved { background: var(--warn-soft); color: var(--warn); font-weight: 600; }

  /* awaiting-clarification section */
  .awaiting { padding: 1rem 1.1rem; display: flex; flex-direction: column; gap: 0.6rem; border-left: 4px solid var(--warn); }
  .aw-head { display: flex; align-items: center; gap: 0.6rem; }
  .aw-title { font-weight: 800; font-size: 1rem; }
  .aw-count { font-size: 0.78rem; font-weight: 800; padding: 0.15rem 0.55rem; border-radius: var(--r-pill); background: var(--warn-soft); color: var(--warn); }
  .aw-lede { font-size: 0.82rem; color: var(--text-muted); margin: 0; }
  .aw-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
  .aw-row { border: 1px solid var(--border); border-radius: var(--r-md); padding: 0.55rem 0.7rem; background: var(--surface-2); display: flex; flex-direction: column; gap: 0.25rem; }
  .aw-main { display: flex; align-items: baseline; justify-content: space-between; gap: 0.6rem; flex-wrap: wrap; }
  .aw-lab { font-weight: 700; }
  .aw-who { font-size: 0.78rem; color: var(--text-muted); }
  .aw-msg { font-size: 0.84rem; color: var(--text); font-style: italic; }

  .help-scrim { position: fixed; inset: 0; border: 0; background: rgba(0, 24, 51, 0.5); z-index: 199; }
  .help-card {
    position: fixed; z-index: 200; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: min(440px, calc(100vw - 2rem)); padding: 1.2rem 1.4rem;
  }
  .help-card h3 { margin-bottom: 0.7rem; }
  .help-card dl { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem 0.9rem; margin: 0; font-size: 0.88rem; }
  .help-card dt { white-space: nowrap; }
  .help-card dd { margin: 0; color: var(--text-muted); }
  .pmark { margin-left: auto; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text-muted); }
  .presence {
    margin: 0 0 0.6rem; padding: 0.35rem 0.7rem; border-radius: var(--r-sm); font-size: 0.85rem; font-weight: 700;
    background: var(--brand-soft); color: var(--heading); border: 1px solid color-mix(in srgb, var(--brand) 30%, var(--border));
  }
</style>
