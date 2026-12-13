<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { chipStyle, ordinal, formatClock, parseMark, validateMarkInput, markPlaceholder, markFormatHint, markInputMode, looksLikeMinutes, formatMark } from '@mgs/ui';
  import { rankByMarks } from '@mgs/scoring';
  import { isDryRun, getSeasonId } from '@mgs/firebase';
  import type { Placement } from '@mgs/config-types';
  import {
    sess,
    initSession,
    claim,
    setName,
    formsForYear,
    scopedEvents,
    pendingCount,
    submittedContestIds,
    submit,
    newAttemptId,
    stationCandidates,
    clarifications,
  } from '$lib/session.svelte';
  import { appUpdate, applyUpdate } from '$lib/updates.svelte';

  const YEAR_LABEL: Record<string, string> = { Y7: 'Year 7', Y8: 'Year 8', Y9: 'Year 9', Y10: 'Year 10' };
  const dryRun = isDryRun();
  const seasonName = getSeasonId();

  let codeInput = $state('');
  let nameInput = $state('');
  let justPlaced = $state('');
  let ariaMsg = $state('');
  let confirmClear = $state(false);
  let savedContest = $state('');
  let savedAttempt = $state('');
  let saveError = $state(false);
  let placeTimer: ReturnType<typeof setTimeout> | undefined;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  let verifyTimer: ReturnType<typeof setTimeout> | undefined;

  type Screen = 'pick-year' | 'pick-event' | 'pick-string' | 'order' | 'confirm' | 'saved';
  // Field events can be entered as each form's best mark ('marks'), which the app ranks; anything
  // can be entered by tapping forms in finishing order ('tap').
  type EntryMode = 'tap' | 'marks';
  let wiz = $state<{ screen: Screen; year: string; eventId: string; str: string; placements: Placement[]; attemptId: string; absent: string[]; winnerMark: string; winnerName: string; mode: EntryMode; marks: Record<string, string> }>({
    screen: 'pick-year',
    year: '',
    eventId: '',
    str: '',
    placements: [],
    attemptId: '',
    absent: [],
    winnerMark: '',
    winnerName: '',
    mode: 'tap',
    marks: {},
  });

  onMount(() => {
    try {
      dismissedBroadcastAt = Number(localStorage.getItem('mgs_bcast_dismissed') ?? 0) || 0;
    } catch {
      /* ignore */
    }
    const code = new URLSearchParams(window.location.search).get('code');
    void initSession(code);
  });

  // Apply a pending app update the moment the prefect is idle on the home screen — the field app
  // silently moves to the new version between races. Mid-entry we never auto-reload (it would wipe
  // a half-entered order); the banner lets them update when ready.
  $effect(() => {
    if (appUpdate.ready && wiz.screen === 'pick-year') applyUpdate();
  });
  onDestroy(() => {
    clearTimeout(placeTimer);
    clearTimeout(clearTimer);
    clearTimeout(verifyTimer);
  });

  const years = $derived(
    [...new Set(sess.forms.map((f) => f.year))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
  );
  const evList = $derived(scopedEvents());
  const selectedEvent = $derived(evList.find((e) => e.id === wiz.eventId));
  // Live plausibility of the winning mark (parses mm:ss too) — flags a 2-second 800m before it's sent.
  const markCheck = $derived(selectedEvent ? validateMarkInput(selectedEvent.id, wiz.winnerMark, selectedEvent.recordUnits) : null);
  // Gentle "you left the winner's name / time blank" nudge — both are optional, so it only
  // asks for a deliberate second tap; it never blocks a submit.
  const nameMissing = $derived(wiz.placements.length > 0 && String(wiz.winnerName ?? '').trim() === '');
  const markMissing = $derived(!!selectedEvent && String(wiz.winnerMark ?? '').trim() === '');
  const missingLabel = $derived(
    nameMissing && markMissing
      ? `the winner's name and the winning ${selectedEvent?.recordUnits === 'metre' ? 'distance' : 'time'}`
      : nameMissing
        ? "the winner's name"
        : markMissing
          ? `the winning ${selectedEvent?.recordUnits === 'metre' ? 'distance' : 'time'}`
          : '',
  );
  let remindBlank = $state(false);
  const yearForms = $derived(wiz.year ? formsForYear(wiz.year) : []);

  // ---- Field events entered as marks ----
  const isField = $derived(selectedEvent?.discipline === 'field');
  const markUnits = $derived(selectedEvent?.recordUnits ?? 'metre');
  const markChecks = $derived(
    Object.fromEntries(yearForms.map((f) => [f.id, validateMarkInput(wiz.eventId, wiz.marks[f.id] ?? '', markUnits)])),
  );
  // Only marks that could be real are ranked: a typo flagged as impossible never takes a place.
  const usable = (id: string): number | null => {
    const c = markChecks[id];
    return c && (c.level === 'ok' || c.level === 'unusual') ? c.value : null;
  };
  const ranked = $derived(rankByMarks(yearForms.map((f) => ({ formId: f.id, mark: usable(f.id) })), markUnits));
  const rankPos = $derived(new Map(ranked.map((p) => [p.formId, p.position])));
  // An unreadable or impossible mark has to be fixed before the result can be reviewed.
  const marksBlocked = $derived(
    yearForms.some((f) => {
      const c = markChecks[f.id];
      return !!c && !c.empty && (c.level === 'invalid' || c.level === 'impossible');
    }),
  );
  const tiedPlaces = $derived(ranked.filter((p, i) => ranked.some((q, j) => j !== i && q.position === p.position)).length);
  function setMode(m: EntryMode) {
    if (wiz.mode === m) return;
    wiz.mode = m;
    wiz.placements = [];
    wiz.absent = [];
    confirmClear = false;
  }
  function reviewMarks() {
    if (!ranked.length || marksBlocked) return;
    wiz.placements = ranked;
    wiz.absent = [];
    // The best mark is the winning mark, so record checking works exactly as before.
    wiz.winnerMark = ranked[0]?.mark != null ? String(ranked[0].mark) : '';
    back('confirm');
  }
  const placedIds = $derived(new Set(wiz.placements.map((p) => p.formId)));
  const pool = $derived(yearForms.filter((f) => !placedIds.has(f.id)));
  const submitted = $derived(submittedContestIds());
  const cands = $derived(stationCandidates(submitted, 4));
  const clarifs = $derived(clarifications());
  let enteredViaTap = $state(false); // came in via the suggestions banner — Back returns to the home screen

  // Human label for a specific race (year__event__string) — the slot label covers a whole slot.
  function contestLabel(cid: string): string {
    const [year, eventId, str] = cid.split('__');
    const ev = sess.events.find((e) => e.id === eventId);
    const evl = ev?.label ?? eventId;
    const yl = YEAR_LABEL[year ?? ''] ?? year ?? '';
    return ev?.isRelay ? `${evl} · ${yl}` : `${evl} · ${yl} · ${str}`;
  }
  // Tap a suggested race to jump straight into recording it (skips year/event/string picking).
  function enterContest(cid: string) {
    const [year, eventId, str] = cid.split('__');
    if (!year || !eventId || !str) return;
    if (!evList.some((e) => e.id === eventId)) return; // not in this station's scope
    enteredViaTap = true;
    wiz.year = year;
    wiz.eventId = eventId;
    wiz.str = str;
    startOrder();
  }
  const contestId = $derived(wiz.year && wiz.eventId && wiz.str ? `${wiz.year}__${wiz.eventId}__${wiz.str}` : '');
  // Confirmed only when THIS write (contest + attempt) is in the local cache — so a
  // correction (same contest id, new attempt) isn't passed off as already-saved.
  const saveConfirmed = $derived(
    !!savedContest && sess.mySubmissions.some((s) => s.contestId === savedContest && s.clientSubmissionId === savedAttempt),
  );
  const lastPlaced = $derived(wiz.placements.at(-1)?.formId ?? '');

  // Each unplaced form on the review screen must be acknowledged as "didn't run" (or added back
  // via Edit) — this catches a forgotten tap WITHOUT altering the submission or scoring (unplaced
  // still = absent = 0). `wiz.absent` is purely a confirm-screen acknowledgement.
  const absentSet = $derived(new Set(wiz.absent));
  const acked = $derived(pool.filter((f) => absentSet.has(f.id)));
  const unacked = $derived(pool.filter((f) => !absentSet.has(f.id)));
  function toggleAbsent(id: string) {
    wiz.absent = absentSet.has(id) ? wiz.absent.filter((x) => x !== id) : [...wiz.absent, id];
  }

  // Venue map overlay — static reference image for finding your way round the field.
  let showMap = $state(false);
  // Results saved on this phone but not yet synced to the tent — surfaced via the sync pill/sheet.
  let showSync = $state(false);
  const pendingList = $derived(sess.mySubmissions.filter((s) => s.pending));

  // Results-tent broadcast: a prominent banner until dismissed. Dismissal is per-message (keyed
  // on its `at` id, remembered locally) so a NEWER message from the tent re-appears.
  let dismissedBroadcastAt = $state(0);
  const activeBroadcast = $derived(
    sess.broadcast?.active && sess.broadcast.message && (sess.broadcast.at ?? 0) > dismissedBroadcastAt ? sess.broadcast : null,
  );
  function dismissBroadcast() {
    const at = sess.broadcast?.at ?? 0;
    dismissedBroadcastAt = at;
    try {
      localStorage.setItem('mgs_bcast_dismissed', String(at));
    } catch {
      /* ignore */
    }
  }

  function pickYear(y: string) {
    enteredViaTap = false;
    wiz.year = y;
    if (evList.length === 1) {
      pickEvent(evList[0]!.id);
    } else {
      wiz.screen = 'pick-event';
    }
  }
  function pickEvent(id: string) {
    wiz.eventId = id;
    const ev = evList.find((e) => e.id === id);
    if (ev && ev.strings.length === 1) {
      wiz.str = ev.strings[0]!;
      startOrder();
    } else {
      wiz.screen = 'pick-string';
    }
  }
  function pickString(s: string) {
    wiz.str = s;
    startOrder();
  }
  function startOrder() {
    wiz.placements = [];
    wiz.absent = [];
    wiz.winnerMark = '';
    wiz.winnerName = '';
    wiz.marks = {};
    wiz.mode = selectedEvent?.discipline === 'field' ? 'marks' : 'tap';
    remindBlank = false;
    wiz.attemptId = newAttemptId();
    wiz.screen = 'order';
  }
  function addForm(formId: string) {
    wiz.placements = [...wiz.placements, { formId, position: wiz.placements.length + 1 }];
    const pos = wiz.placements.length;
    navigator.vibrate?.(15); // a confident tick under glove/sun
    justPlaced = formId;
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => (justPlaced = ''), 650);
    ariaMsg = `${label(formId)} placed ${ordinal(pos)}. ${pos} of ${yearForms.length} placed.`;
    confirmClear = false;
  }
  function removeAt(i: number) {
    wiz.placements = wiz.placements.filter((_, idx) => idx !== i).map((p, idx) => ({ ...p, position: idx + 1 }));
  }
  function undo() {
    wiz.placements = wiz.placements.slice(0, -1);
  }
  function clearAll() {
    // Two-tap guard: one stray glove-tap shouldn't wipe a finishing order.
    if (!confirmClear) {
      confirmClear = true;
      clearTimeout(clearTimer);
      clearTimer = setTimeout(() => (confirmClear = false), 2500);
      return;
    }
    confirmClear = false;
    wiz.placements = [];
  }
  // Remind once if the winner's name or mark is blank — a second tap sends it anyway.
  function attemptSubmit() {
    if (!remindBlank && (nameMissing || markMissing)) {
      remindBlank = true;
      return;
    }
    doSubmit();
  }
  function doSubmit() {
    if (!contestId || !wiz.placements.length) return;
    saveError = false;
    savedContest = contestId;
    savedAttempt = wiz.attemptId;
    // Parse the winning mark to a stored number (seconds/metres). parseMark accepts mm:ss for
    // track times too, and returns null for blank/garbage, so the optional mark can't crash submit.
    const winnerMark = parseMark(wiz.winnerMark, selectedEvent?.recordUnits ?? 'second', looksLikeMinutes(selectedEvent?.id ?? ''));
    // The winner's name rides along on the 1st-place placement (athleteName) — it persists
    // through the commit and is shown to the results tent. Capped to match validatePlacements.
    const winnerName = String(wiz.winnerName ?? '').trim().slice(0, 60);
    const placements = winnerName
      ? wiz.placements.map((p, i) => (i === 0 ? { ...p, athleteName: winnerName } : p))
      : wiz.placements;
    submit({ contestId, year: wiz.year, event: wiz.eventId, string: wiz.str }, placements, wiz.attemptId, winnerMark);
    wiz.screen = 'saved';
    clearTimeout(verifyTimer);
    const c = contestId;
    const a = wiz.attemptId;
    verifyTimer = setTimeout(() => {
      // This exact write (contest + attempt) should have surfaced in the local cache by now,
      // even offline. If not — or it hard-rejected — tell the prefect rather than fake success.
      const landed = sess.mySubmissions.some((s) => s.contestId === c && s.clientSubmissionId === a);
      if (sess.lastWriteError || !landed) saveError = true;
    }, 6000);
  }
  function resetSave() {
    clearTimeout(verifyTimer);
    savedContest = '';
    savedAttempt = '';
    saveError = false;
  }
  function another() {
    resetSave();
    enteredViaTap = false;
    remindBlank = false;
    wiz = { screen: 'pick-year', year: '', eventId: '', str: '', placements: [], attemptId: '', absent: [], winnerMark: '', winnerName: '', mode: 'tap', marks: {} };
  }
  function correction() {
    resetSave();
    enteredViaTap = false;
    remindBlank = false;
    wiz.placements = [];
    wiz.absent = [];
    wiz.winnerMark = '';
    wiz.winnerName = '';
    wiz.marks = {};
    wiz.mode = selectedEvent?.discipline === 'field' ? 'marks' : 'tap';
    wiz.attemptId = newAttemptId();
    wiz.screen = 'order';
  }
  function changeNameScreen() {
    nameInput = sess.prefectName;
    sess.phase = 'need-name';
  }
  function cancelName() {
    if (sess.prefectName) sess.phase = 'ready'; // only first-run has no existing name
  }
  function label(formId: string): string {
    return sess.forms.find((f) => f.id === formId)?.label ?? formId;
  }
  function colour(formId: string): string {
    return sess.forms.find((f) => f.id === formId)?.colour ?? '#5b6770';
  }
  function back(to: Screen) {
    remindBlank = false;
    wiz.screen = to;
  }
</script>

{#if dryRun}
  <div class="dryrun-banner">⚠ DRY RUN — “{seasonName}” · practice mode, results won't count</div>
{/if}
{#if sess.phase === 'loading'}
  <div class="center-screen"><p class="muted">Getting ready…</p></div>
{:else if sess.phase === 'need-code'}
  <div class="center-screen">
    <div class="card" style="padding:1.5rem; width:100%; max-width:420px; display:flex; flex-direction:column; gap:1rem;">
      <div class="brandline">
        <img class="brand-crest" src="/favicon.svg" alt="" />
        <div>
          <div class="eyebrow">Manchester Grammar School</div>
          <h1 style="font-size:1.4rem;">Results Entry</h1>
        </div>
      </div>
      {#if sess.sessionExpired}
        <p class="err" style="margin:0;">Your station sign-in has ended on this device. The results tent may have switched your code off. Re-scan your QR code or re-enter your access code to carry on, or ask the tent for a new one.</p>
      {/if}
      <p class="muted">Scan your station's QR code, or type the access code from your sheet.</p>
      <div class="field">
        <label for="code">Access code</label>
        <input id="code" bind:value={codeInput} autocapitalize="characters" autocomplete="off" placeholder="e.g. 7K2QPM" />
      </div>
      {#if sess.error}<p class="err">{sess.error}</p>{/if}
      <button class="btn btn-primary btn-lg btn-block" onclick={() => claim(codeInput)}>Continue</button>
    </div>
  </div>
{:else if sess.phase === 'claiming'}
  <div class="center-screen"><p class="muted">Checking access code…</p></div>
{:else if sess.phase === 'need-name'}
  <div class="center-screen">
    <div class="card" style="padding:1.5rem; width:100%; max-width:420px; display:flex; flex-direction:column; gap:1rem;">
      <h1 style="font-size:1.4rem;">What's your name?</h1>
      <p class="muted">Your <b>full name</b> is attached to every result you enter, so the results tent can contact you if there's a query about the data. This is required.</p>
      <div class="field">
        <label for="name">Your full name</label>
        <input
          id="name"
          bind:value={nameInput}
          autocomplete="name"
          autocapitalize="words"
          placeholder="e.g. Aisha Patel"
          onkeydown={(e) => { if (e.key === 'Enter' && nameInput.trim().length >= 2) setName(nameInput); }}
        />
      </div>
      <button class="btn btn-primary btn-lg btn-block" disabled={nameInput.trim().length < 2} onclick={() => setName(nameInput)}>
        Start
      </button>
      {#if sess.prefectName}
        <button class="btn btn-block" onclick={cancelName}>Cancel</button>
      {/if}
    </div>
  </div>
{:else}
  <!-- READY -->
  <div class="app">
    <div class="statusbar" data-theme="dark">
      <img class="sb-crest" src="/favicon.svg" alt="" />
      <span class="station">📍 {sess.station?.areaCode ?? 'Station'}</span>
      <span class="spacer"></span>
      <button class="pill map pill-btn" onclick={() => (showMap = true)}>🗺 Map</button>
      {#if pendingCount() > 0}
        <button class="pill sync pill-btn" onclick={() => (showSync = true)}>↻ {pendingCount()} to sync</button>
      {/if}
      {#if sess.online}
        <span class="pill online">● Online</span>
      {:else}
        <span class="pill offline">● Offline</span>
      {/if}
    </div>
    <span class="sr-only" role="status" aria-live="polite">{ariaMsg}</span>

    {#if appUpdate.ready && wiz.screen !== 'pick-year'}
      <button class="update-banner" onclick={applyUpdate}>🔄 A new version is ready — tap to update</button>
    {/if}

    {#if activeBroadcast}
      <div class="broadcast" role="alert">
        <span class="bc-icon" aria-hidden="true">📢</span>
        <div class="bc-text">
          <div class="bc-msg">{activeBroadcast.message}</div>
          <div class="bc-from">— {activeBroadcast.byName || 'Results tent'}</div>
        </div>
        <button class="bc-dismiss" onclick={dismissBroadcast}>Got it ✕</button>
      </div>
    {/if}

    <!-- Winning time/distance field — shared so a prefect can enter it BEFORE the finishing order
         (on the order screen) or when reviewing (on the confirm screen); same value either way. -->
    {#snippet markField()}
      {#if selectedEvent}
        <div class="mark-field">
          <label for="winmark">
            Winning {selectedEvent.recordUnits === 'metre' ? 'distance' : 'time'}
            <span class="opt">— optional, for record checking</span>
          </label>
          <p class="mark-format">{markFormatHint(selectedEvent.id, selectedEvent.recordUnits)}</p>
          <input
            id="winmark"
            type="text"
            inputmode={markInputMode(selectedEvent.id, selectedEvent.recordUnits)}
            placeholder={markPlaceholder(selectedEvent.id, selectedEvent.recordUnits)}
            bind:value={wiz.winnerMark}
          />
          {#if markCheck && !markCheck.empty && markCheck.level !== 'ok'}
            <p class="mark-warn {markCheck.level}">{markCheck.level === 'unusual' ? '⚠️' : '🚫'} {markCheck.message}</p>
          {:else if wiz.placements[0]}
            <p class="mark-hint">The winner's mark — {label(wiz.placements[0].formId)}.</p>
          {/if}
        </div>
      {/if}
    {/snippet}

    {#if wiz.screen === 'pick-year'}
      <div class="step">
        {#if pendingCount() > 0}
          <button class="unsynced-banner" class:off={!sess.online} onclick={() => (showSync = true)}>
            ↻ {pendingCount()} result{pendingCount() === 1 ? '' : 's'} not yet sent{sess.online ? ' — sending…' : ' — stay near signal'}
          </button>
        {/if}
        {#if clarifs.length}
          <div class="clarify-card">
            <div class="clarify-head">❓ The results tent has {clarifs.length === 1 ? 'a question' : 'questions'}</div>
            {#each clarifs as c (c.contestId)}
              <button class="clarify-row" onclick={() => enterContest(c.contestId)}>
                <span class="clarify-lab">{contestLabel(c.contestId)}</span>
                <span class="clarify-msg">“{c.message}”</span>
                <span class="clarify-foot"><span class="clarify-by">— {c.byName}</span><span class="clarify-go">Re-check &amp; resend →</span></span>
              </button>
            {/each}
          </div>
        {/if}
        {#if cands.items.length && evList.length}
          <div class="nn-card">
            <div class="nn-head">⏱ Your station — tap the race you're recording</div>
            {#each cands.items as c (c.contestId)}
              <button class="nn-row" class:near={c.near} onclick={() => enterContest(c.contestId)}>
                <span class="nn-tag" class:now={c.near}>
                  {#if c.near}<span class="nn-dot"></span>{/if}{formatClock(c.time + cands.offset)}
                </span>
                <span class="nn-lab">{contestLabel(c.contestId)}</span>
                <span class="nn-go">Enter →</span>
              </button>
            {/each}
            <div class="nn-foot">Running ahead or behind? These are just the nearest few — if yours isn't here, pick it from the menu below.</div>
          </div>
        {/if}
        <h2 class="step-title">Which year group?</h2>
        {#if !years.length}
          <p class="muted">Loading event data…</p>
        {/if}
        <div class="choice-grid">
          {#each years as y}
            <button class="choice" onclick={() => pickYear(y)}>{YEAR_LABEL[y] ?? y}</button>
          {/each}
        </div>
        <p class="muted" style="text-align:center;">Signed in as {sess.prefectName}</p>
        <div style="display:flex; gap:0.5rem; align-self:center;">
          <button class="btn btn-ghost" style="padding:0.5rem 0.9rem;" onclick={changeNameScreen}>change name</button>
        </div>
      </div>
    {:else if wiz.screen === 'pick-event'}
      <div class="step">
        <h2 class="step-title">Which event?</h2>
        <p class="step-sub">{YEAR_LABEL[wiz.year] ?? wiz.year}</p>
        <div class="choice-grid">
          {#each evList as e}
            <button class="choice" onclick={() => pickEvent(e.id)}>{e.label}</button>
          {/each}
        </div>
        <div class="actionbar"><button class="btn btn-block" onclick={() => back('pick-year')}>← Back</button></div>
      </div>
    {:else if wiz.screen === 'pick-string'}
      <div class="step">
        <h2 class="step-title">Which race?</h2>
        <p class="step-sub">{YEAR_LABEL[wiz.year] ?? wiz.year} · {selectedEvent?.label}</p>
        <div class="choice-grid cols-3">
          {#each selectedEvent?.strings ?? [] as s}
            {@const done = submitted.has(`${wiz.year}__${wiz.eventId}__${s}`)}
            <button class="choice" onclick={() => pickString(s)}>
              {s}
              <span class="sublabel">{s} race</span>
              {#if done}<span class="done-badge">✓ sent</span>{/if}
            </button>
          {/each}
        </div>
        <div class="actionbar"><button class="btn btn-block" onclick={() => back(evList.length === 1 ? 'pick-year' : 'pick-event')}>← Back</button></div>
      </div>
    {:else if wiz.screen === 'order'}
      <div class="step">
        <h2 class="step-title">{wiz.mode === 'marks' ? 'Best marks' : 'Finishing order'}</h2>
        <p class="step-sub">{YEAR_LABEL[wiz.year] ?? wiz.year} · {selectedEvent?.label} · {wiz.str} race</p>
        {#if submitted.has(contestId)}
          <p class="pill sync" style="align-self:flex-start;">⚠ Already submitted — this will replace it</p>
        {/if}
        {#if isField}
          <div class="mode-toggle" role="group" aria-label="How to enter this result">
            <button type="button" aria-pressed={wiz.mode === 'marks'} onclick={() => setMode('marks')}>Enter {markUnits === 'metre' ? (wiz.eventId === 'highJump' ? 'heights' : 'distances') : 'times'}</button>
            <button type="button" aria-pressed={wiz.mode === 'tap'} onclick={() => setMode('tap')}>Tap the order</button>
          </div>
        {/if}

        {#if wiz.mode === 'marks'}
          <p class="muted" style="margin:0;">
            Type each form's <b>best</b> {markUnits === 'metre' ? 'mark in metres' : 'time'}. The app works out the places. Leave a form blank if it didn't compete.
          </p>
          <div class="marks">
            {#each yearForms as f (f.id)}
              {@const chk = markChecks[f.id]}
              {@const pos = rankPos.get(f.id)}
              <div class="mark-row" class:has={!!pos}>
                <span class="pchip" style={chipStyle(f.colour)}>{f.label}</span>
                <input
                  type="text"
                  inputmode={markInputMode(wiz.eventId, markUnits)}
                  autocomplete="off"
                  aria-label="Best mark for {f.label}"
                  placeholder={markPlaceholder(wiz.eventId, markUnits)}
                  bind:value={wiz.marks[f.id]}
                />
                <span class="mrank" aria-live="polite">{pos ? ordinal(pos) : ''}</span>
              </div>
              {#if chk && !chk.empty && chk.level !== 'ok'}
                <p class="mark-warn {chk.level === 'invalid' ? 'impossible' : chk.level}">{chk.level === 'unusual' ? '⚠️' : '🚫'} {chk.message}</p>
              {/if}
            {/each}
          </div>
          <p class="progress-pill">
            {ranked.length} of {yearForms.length} with a mark{tiedPlaces ? ` · ${tiedPlaces} sharing a place` : ''}
          </p>
          <div class="actionbar">
            <button class="btn btn-block" onclick={() => back(enteredViaTap ? 'pick-year' : 'pick-string')}>← Back</button>
            <button class="btn btn-primary" style="flex:1;" disabled={!ranked.length || marksBlocked} onclick={reviewMarks}>Review →</button>
          </div>
        {:else}
        {@render markField()}

        <p class="progress-pill">Placed {wiz.placements.length} of {yearForms.length}</p>

        {#if pool.length}
          <p class="muted" style="margin-bottom:-0.3rem;">Tap forms in the order they finished:</p>
        {:else}
          <p class="muted" style="text-align:center;">All forms placed 🎉</p>
        {/if}
        <!-- Stable board: every form keeps its slot; placed ones become a dimmed ghost
             showing where they finished. The pool sits ABOVE the running order so placing a
             form grows the list below it — the tap targets never shift under your thumb. -->
        <div class="pool">
          {#each yearForms as f (f.id)}
            {@const placedPos = wiz.placements.find((p) => p.formId === f.id)?.position}
            {#if placedPos}
              <div class="formbtn ghost" class:flash={justPlaced === f.id} aria-label="{f.label} placed {ordinal(placedPos)}">
                <span class="ghost-pos">{ordinal(placedPos)}</span>
                <span class="ghost-label">{f.label}</span>
              </div>
            {:else}
              <button
                class="formbtn"
                style={chipStyle(f.colour)}
                onclick={() => addForm(f.id)}
              >{f.label}</button>
            {/if}
          {/each}
        </div>

        {#if wiz.placements.length}
          <div class="placed compact">
            {#each wiz.placements as p, i (p.formId)}
              <div class="placed-row" class:flash={justPlaced === p.formId}>
                <span class="pos">{ordinal(p.position)}</span>
                <span class="pchip" style={chipStyle(colour(p.formId))}>{label(p.formId)}</span>
                <button class="remove" aria-label="Remove {label(p.formId)}" onclick={() => removeAt(i)}>✕</button>
              </div>
            {/each}
          </div>
        {/if}

        <div class="actionbar">
          {#if wiz.placements.length}
            <button class="btn undo-btn" onclick={undo}>↩ Undo {label(lastPlaced)}</button>
            <button class="btn" class:armed={confirmClear} onclick={clearAll}>{confirmClear ? 'Tap again' : 'Clear'}</button>
          {:else}
            <button class="btn btn-block" onclick={() => back(enteredViaTap ? 'pick-year' : 'pick-string')}>← Back</button>
          {/if}
          <button class="btn btn-primary" style="flex:1;" disabled={!wiz.placements.length} onclick={() => back('confirm')}>Review →</button>
        </div>
        {/if}
      </div>
    {:else if wiz.screen === 'confirm'}
      <div class="step">
        <h2 class="step-title">Check &amp; submit</h2>
        <p class="step-sub">{YEAR_LABEL[wiz.year] ?? wiz.year} · {selectedEvent?.label} · {wiz.str} race</p>
        <div class="placed">
          {#each wiz.placements as p}
            <div class="placed-row" style="grid-template-columns: 3.4rem 1fr auto;">
              <span class="pos">{ordinal(p.position)}</span>
              <span><span class="pchip" style={chipStyle(colour(p.formId))}>{label(p.formId)}</span></span>
              <span class="pmark">{p.mark != null ? formatMark(p.mark, markUnits) : ''}</span>
            </div>
          {/each}
        </div>
        {#if pool.length}
          <div class="warn-card" class:resolved={unacked.length === 0}>
            {#if unacked.length}
              <b>{unacked.length} of {yearForms.length} forms not placed.</b><br />
              Tap any that <b>didn't run</b>, or Edit to add a forgotten one.
            {:else}
              <b>All forms accounted for.</b> {acked.length} marked as didn't run.
            {/if}
            <div class="leftovers">
              {#each pool as f (f.id)}
                <button type="button" class="leftover" class:acked={absentSet.has(f.id)} onclick={() => toggleAbsent(f.id)}>
                  <span class="lo-chip" style={chipStyle(colour(f.id))}>{f.label}</span>
                  <span class="lo-state">{absentSet.has(f.id) ? "✓ didn't run" : "didn't run?"}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
        {#if wiz.mode !== 'marks'}{@render markField()}{/if}
        {#if wiz.placements[0]}
          <div class="mark-field">
            <label for="winname">
              Winner's name
              <span class="opt">— optional, shown to the results tent</span>
            </label>
            <input
              id="winname"
              type="text"
              autocapitalize="words"
              autocomplete="off"
              placeholder="e.g. Aisha Patel"
              bind:value={wiz.winnerName}
            />
            <p class="mark-hint">The student who came 1st — {label(wiz.placements[0].formId)}.</p>
          </div>
        {/if}
        {#if remindBlank && missingLabel}
          <div class="blank-remind">
            💡 You haven't added <b>{missingLabel}</b>. Add it above if you have it — or tap <b>Submit anyway</b> to send without it.
          </div>
        {/if}
        <div class="actionbar">
          <button class="btn" onclick={() => back('order')}>← Edit</button>
          <button class="btn btn-primary" style="flex:1;" onclick={attemptSubmit}>
            {remindBlank && missingLabel ? 'Submit anyway' : 'Submit result'}
          </button>
        </div>
      </div>
    {:else if wiz.screen === 'saved'}
      <div class="step">
        {#if saveError}
          <div class="saved-hero error">
            <div class="tick">⚠️</div>
            <h2 class="step-title">Couldn't confirm save</h2>
            <p class="muted">{sess.lastWriteError || 'This result may not have saved on your phone.'} Please try again.</p>
          </div>
          <button class="btn btn-primary btn-lg btn-block" onclick={() => back('confirm')}>← Back &amp; try again</button>
        {:else}
          <div class="saved-hero">
            <div class="tick">✅</div>
            <h2 class="step-title">Saved!</h2>
            {#if !saveConfirmed}
              <p class="muted">Saving on your phone…</p>
            {:else if sess.online}
              <p class="muted">Saved &amp; sent to the results tent.</p>
            {:else}
              <p class="muted">Saved on your phone — it'll sync automatically when you're back in signal.</p>
            {/if}
            <p class="step-sub">{YEAR_LABEL[wiz.year] ?? wiz.year} · {selectedEvent?.label} · {wiz.str} race</p>
          </div>
          <div class="placed receipt">
            {#each wiz.placements as p (p.formId)}
              <div class="placed-row" style="grid-template-columns: 3.4rem 1fr auto;">
                <span class="pos">{ordinal(p.position)}</span>
                <span><span class="pchip" style={chipStyle(colour(p.formId))}>{label(p.formId)}</span></span>
                <span class="pmark">{p.mark != null ? formatMark(p.mark, markUnits) : ''}</span>
              </div>
            {/each}
          </div>
          <button class="btn btn-primary btn-lg btn-block" onclick={another}>Enter another result</button>
          <button class="btn btn-block" onclick={correction}>Submit a correction to this race</button>
          {#if pendingCount() > 0 && !sess.online}
            <p class="muted" style="text-align:center;">↻ {pendingCount()} result{pendingCount() === 1 ? '' : 's'} waiting — find signal before you leave the field.</p>
          {/if}
        {/if}
      </div>
    {/if}

    {#if showSync}
      <button class="sheet-scrim" aria-label="Close" onclick={() => (showSync = false)}></button>
      <div class="sync-sheet" role="dialog" aria-label="Results waiting to sync">
        <h3>↻ {pendingList.length} result{pendingList.length === 1 ? '' : 's'} waiting to send</h3>
        {#if sess.online}
          <p class="muted">You're online — these should send any moment. Keep the app open until the count clears.</p>
        {:else}
          <p class="muted">You're offline. These are saved safely on your phone and will send the moment you're back in signal — please stay near the field until they do.</p>
        {/if}
        {#if pendingList.length}
          <ul class="sync-list">
            {#each pendingList as s (s.contestId + s.clientSubmissionId)}
              <li>{contestLabel(s.contestId)}</li>
            {/each}
          </ul>
        {:else}
          <p class="muted">✓ Everything's synced.</p>
        {/if}
        <button class="btn btn-primary btn-block" onclick={() => (showSync = false)}>Close</button>
      </div>
    {/if}

    {#if showMap}
      <div class="map-overlay" role="dialog" aria-label="Venue map">
        <div class="map-bar">
          <span class="map-title">📍 Venue map</span>
          <span class="spacer"></span>
          <a class="btn btn-ghost map-act" href="/venue-map.webp" target="_blank" rel="noopener">Full size ↗</a>
          <button class="btn map-act" onclick={() => (showMap = false)}>✕ Close</button>
        </div>
        <div class="map-scroll">
          <img src="/venue-map.webp" alt="Sports Day venue map showing the track, field events, the hub, refreshments, first aid and toilets." />
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  /* Results-tent clarification request — bounce a sent-back race back into the wizard. */
  .clarify-card {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: var(--warn-soft);
    border: 1px solid color-mix(in srgb, var(--warn) 38%, transparent);
    border-radius: var(--r-lg);
    padding: 0.8rem;
    margin-bottom: 1rem;
    box-shadow: var(--shadow-sm);
  }
  .clarify-head {
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--warn);
  }
  .clarify-row {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    width: 100%;
    text-align: left;
    appearance: none;
    cursor: pointer;
    border: 1px solid color-mix(in srgb, var(--warn) 38%, transparent);
    border-radius: var(--r-md);
    background: var(--surface);
    padding: 0.7rem 0.8rem;
  }
  .clarify-row:active { transform: scale(0.99); }
  .clarify-lab { font-weight: 800; font-size: 1rem; color: var(--text); }
  .clarify-msg { font-size: 0.92rem; color: var(--warn); font-style: italic; }
  .clarify-foot { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; flex-wrap: wrap; }
  .clarify-by { font-size: 0.78rem; color: var(--warn); }
  .clarify-go { font-weight: 800; font-size: 0.85rem; color: var(--warn); white-space: nowrap; }

  .nn-card {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--r-lg);
    padding: 0.7rem;
    margin-bottom: 1rem;
    box-shadow: var(--shadow-sm);
  }
  .nn-head {
    font-size: 0.78rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .nn-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    text-align: left;
    appearance: none;
    cursor: pointer;
    border: 1px solid var(--border);
    border-radius: var(--r-md);
    background: var(--surface-2);
    padding: 0.6rem 0.7rem;
    min-height: 3rem;
  }
  .nn-row:active { transform: scale(0.99); }
  .nn-row.near { border-color: var(--up); background: var(--up-soft); }
  .nn-foot { font-size: 0.78rem; color: var(--text-muted); text-align: center; padding: 0.1rem 0.2rem 0; line-height: 1.35; }
  .nn-tag {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.72rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-muted);
    min-width: 4.4rem;
  }
  .nn-tag.now { color: var(--up-text); }
  .nn-dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--down);
    animation: nnpulse 1.6s infinite;
  }
  .nn-lab {
    flex: 1;
    font-weight: 800;
    font-size: 1rem;
    color: var(--text);
    min-width: 0;
  }
  .nn-go {
    flex: none;
    font-weight: 800;
    font-size: 0.85rem;
    color: var(--brand);
    white-space: nowrap;
  }
  @keyframes nnpulse {
    0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--down) 50%, transparent); }
    70% { box-shadow: 0 0 0 0.4rem transparent; }
    100% { box-shadow: 0 0 0 0 transparent; }
  }
  @media (prefers-reduced-motion: reduce) {
    .nn-dot { animation: none; }
  }

  /* Tappable sync pill + unsynced banner + waiting-to-sync sheet */
  .pill-btn { appearance: none; cursor: pointer; font: inherit; }
  .unsynced-banner {
    appearance: none; cursor: pointer; width: 100%; text-align: center;
    border: 1px solid color-mix(in srgb, var(--warn) 38%, transparent); background: var(--warn-soft); color: var(--warn);
    font-weight: 800; font-size: 0.9rem; border-radius: var(--r-md); padding: 0.6rem 0.8rem; margin-bottom: 0.8rem;
  }
  .unsynced-banner.off { border-color: color-mix(in srgb, var(--warn) 60%, transparent); background: var(--warn-soft); }
  .sheet-scrim { position: fixed; inset: 0; border: 0; background: rgba(0, 24, 51, 0.55); z-index: 199; }
  .sync-sheet {
    position: fixed; z-index: 200; left: 50%; bottom: 0; transform: translateX(-50%);
    width: min(460px, 100vw); background: var(--surface); color: var(--text);
    border-radius: var(--r-xl) var(--r-xl) 0 0; padding: 1.1rem 1.2rem calc(1.1rem + env(safe-area-inset-bottom));
    display: flex; flex-direction: column; gap: 0.7rem; box-shadow: 0 -8px 30px rgba(0, 24, 51, 0.25);
  }
  .sync-sheet h3 { font-size: 1.1rem; }
  .sync-list { margin: 0; padding-left: 1.1rem; display: flex; flex-direction: column; gap: 0.3rem; font-weight: 600; }

  /* "Didn't run" acknowledgement on the review screen */
  .warn-card.resolved { border-color: color-mix(in srgb, var(--up) 45%, transparent); background: var(--up-soft); color: var(--up-text); }
  .leftovers { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.6rem; }
  .leftover {
    appearance: none; cursor: pointer; display: inline-flex; align-items: center; gap: 0.4rem;
    border: 1px dashed var(--border-strong); background: var(--surface); border-radius: 999px; padding: 0.25rem 0.55rem 0.25rem 0.3rem;
  }
  .leftover.acked { border-style: solid; border-color: color-mix(in srgb, var(--up) 45%, transparent); background: var(--up-soft); }
  .lo-chip { font-weight: 800; font-size: 0.82rem; padding: 0.1rem 0.45rem; border-radius: 7px; }
  .lo-state { font-size: 0.78rem; font-weight: 700; color: var(--text-muted); }
  .leftover.acked .lo-state { color: var(--up-text); }

  /* Winning time/distance input on the review screen */
  .mark-field { display: flex; flex-direction: column; gap: 0.35rem; }
  .mark-field label { font-weight: 700; font-size: 0.92rem; }
  .mark-field .opt { font-weight: 500; color: var(--text-muted); font-size: 0.8rem; }
  .mark-field input {
    padding: 0.65rem 0.7rem; font-size: 1.1rem; border: 1px solid var(--border-strong); border-radius: var(--r-md); background: var(--surface); color: var(--text);
  }
  .mark-hint { font-size: 0.78rem; color: var(--text-muted); margin: 0; }
  .mark-format { font-size: 0.82rem; color: var(--text-muted); margin: 0; font-weight: 600; }
  .mark-warn { font-size: 0.82rem; font-weight: 700; margin: 0; padding: 0.4rem 0.6rem; border-radius: 8px; }
  .mark-warn.unusual { background: var(--warn-soft); color: var(--warn); }
  .mark-warn.impossible, .mark-warn.invalid { background: var(--danger-soft); color: var(--danger); }
  .blank-remind {
    background: var(--warn-soft); border: 1px solid color-mix(in srgb, var(--warn) 38%, transparent); color: var(--warn);
    font-size: 0.88rem; border-radius: var(--r-md); padding: 0.7rem 0.85rem; line-height: 1.4;
  }

  /* Results-tent broadcast banner — deliberately loud so an urgent field message can't be missed. */
  .broadcast {
    display: flex; align-items: flex-start; gap: 0.6rem;
    background: var(--warn-soft); border: 2px solid var(--warn); color: var(--warn);
    border-radius: var(--r-lg); padding: 0.8rem 0.9rem; margin-bottom: 0.9rem;
    box-shadow: var(--shadow);
  }
  .bc-icon { font-size: 1.3rem; line-height: 1.2; flex: none; }
  .bc-text { flex: 1; min-width: 0; }
  .bc-msg { font-weight: 800; font-size: 1.02rem; line-height: 1.35; overflow-wrap: anywhere; }
  .bc-from { font-size: 0.78rem; color: var(--warn); margin-top: 0.2rem; }
  .bc-dismiss {
    appearance: none; cursor: pointer; flex: none; align-self: center;
    border: 1px solid color-mix(in srgb, var(--warn) 38%, transparent); background: var(--surface); color: var(--warn);
    font-weight: 800; font-size: 0.8rem; border-radius: 999px; padding: 0.45rem 0.7rem; white-space: nowrap;
  }

  /* "New version ready" pill — shown mid-entry (idle at home it auto-applies instead). */
  .update-banner {
    appearance: none; cursor: pointer; width: 100%; text-align: center;
    border: 1px solid color-mix(in srgb, var(--brand) 30%, transparent); background: var(--brand-soft); color: var(--brand);
    font-weight: 800; font-size: 0.88rem; border-radius: var(--r-md); padding: 0.6rem 0.8rem; margin-bottom: 0.9rem;
  }

  /* Venue map: a tappable pill in the status bar opens a full-screen overlay. */
  .pill.map { background: rgba(255, 255, 255, 0.12); color: #fff; font-size: 0.75rem; }
  .map-overlay {
    position: fixed;
    inset: 0;
    z-index: 210;
    background: var(--surface);
    display: flex;
    flex-direction: column;
  }
  .map-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: calc(0.6rem + env(safe-area-inset-top)) max(0.8rem, env(safe-area-inset-right)) 0.6rem
      max(0.8rem, env(safe-area-inset-left));
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  .map-bar .map-title { font-weight: 800; }
  .map-bar .spacer { flex: 1; }
  .map-bar .map-act { min-height: 40px; padding: 0.4rem 0.7rem; font-size: 0.9rem; }
  .map-scroll {
    flex: 1;
    overflow: auto;
    -webkit-overflow-scrolling: touch;
    background: var(--surface-3);
    padding-bottom: env(safe-area-inset-bottom);
  }
  .map-scroll img { display: block; width: 100%; height: auto; }
  /* Field events entered as marks */
  .mode-toggle { display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid var(--border-strong); border-radius: var(--r-md); overflow: hidden; }
  .mode-toggle button { font: inherit; font-weight: 800; min-height: 48px; border: 0; background: var(--surface); color: var(--text); cursor: pointer; }
  .mode-toggle button + button { border-left: 1px solid var(--border-strong); }
  .mode-toggle button[aria-pressed='true'] { background: var(--brand); color: var(--on-brand); }
  .marks { display: flex; flex-direction: column; gap: 0.45rem; }
  .mark-row { display: grid; grid-template-columns: 7.2rem minmax(0, 1fr) 2.8rem; gap: 0.5rem; align-items: center; }
  .mark-row .pchip { justify-self: start; font-weight: 800; padding: 0.3rem 0.5rem; border-radius: var(--r-sm); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mark-row input { width: 100%; min-width: 0; font-size: 1.15rem; font-variant-numeric: tabular-nums; min-height: 48px; }
  .mrank { font-weight: 800; font-size: 1.05rem; text-align: right; color: var(--heading); font-variant-numeric: lining-nums tabular-nums; }
  .pmark { font-weight: 700; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  @media (forced-colors: active) {
    .mode-toggle button[aria-pressed='true'] { outline: 3px solid CanvasText; outline-offset: -3px; }
  }
</style>
