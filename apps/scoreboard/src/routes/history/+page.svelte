<script lang="ts">
  /**
   * Hall of Fame: every past Sports Day's champions and the records broken that year, newest
   * first. Past seasons are the archived ones (read-only after rollover); the live season joins
   * once its champions have been revealed. Form codes only — never a student's name.
   */
  import { onMount } from 'svelte';
  import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
  import { getDb, getSeasonId } from '@mgs/firebase';
  import { seasonYear } from '@mgs/config-types';
  import type { Standings, FormStanding } from '@mgs/config-types';
  import { sortByPos, chipStyle, formatMark } from '@mgs/ui';
  import { season, startSeason, allForms, formsForYear, YEAR_ORDER, YEAR_META } from '$lib/season.svelte';
  import Crest from '$lib/components/Crest.svelte';
  import { isKioskDisplay, setTheme } from '$lib/theme';

  interface PastSeason {
    id: string;
    year: string;
    standings: Standings;
  }

  let archived = $state<PastSeason[]>([]);
  let loaded = $state(false);
  let failed = $state(false);

  onMount(() => {
    startSeason();
    setTheme(isKioskDisplay());
    void (async () => {
      try {
        const db = getDb();
        const snap = await getDocs(query(collection(db, 'seasons'), where('status', '==', 'archived')));
        const out: PastSeason[] = [];
        for (const d of snap.docs) {
          const st = await getDoc(doc(db, `standings/${d.id}`));
          const standings = st.data() as Standings | undefined;
          // A season that never got a result (a rehearsal archived by mistake) has no champions.
          if (standings && allForms(standings).some((f) => f.total > 0)) out.push({ id: d.id, year: seasonYear(d.id), standings });
        }
        archived = out;
      } catch {
        failed = true;
      } finally {
        loaded = true;
      }
    })();
  });

  // The live season counts once its champions are revealed.
  const liveSeason = $derived.by((): PastSeason | null => {
    const s = season.standings;
    if (!s || season.control?.mode !== 'revealed') return null;
    if (!allForms(s).some((f) => f.total > 0)) return null;
    const id = getSeasonId();
    return { id, year: seasonYear(id), standings: s };
  });

  const seasons = $derived(
    [...(liveSeason ? [liveSeason] : []), ...archived.filter((a) => a.id !== liveSeason?.id)].sort((a, b) =>
      b.year.localeCompare(a.year),
    ),
  );

  const champion = (s: Standings): FormStanding | null => sortByPos(allForms(s), 'schoolPos')[0] ?? null;
  const yearChampion = (s: Standings, y: string): FormStanding | null => sortByPos(formsForYear(s, y), 'yearPos')[0] ?? null;
  const eventLabel = (id: string) => season.events.find((e) => e.id === id)?.label ?? id;
</script>

<svelte:head><title>Hall of Fame — MGS Sports Day</title></svelte:head>

<div class="hof">
  <header class="hh">
    <span class="mark screen-dark"><Crest decorative /></span>
    <span class="mark screen-light"><Crest variant="colour" decorative /></span>
    <div class="ht">
      <div class="eyebrow">Manchester Grammar School</div>
      <h1>Hall of Fame</h1>
      <div class="sub">Sports Day champions and record breakers</div>
    </div>
    <a class="back" href="/">← Live scoreboard</a>
  </header>

  {#if !loaded}
    <div class="await">Loading…</div>
  {:else if failed}
    <div class="await">Couldn't load past seasons. Check the connection and refresh.</div>
  {:else if !seasons.length}
    <div class="await">The Hall of Fame fills up after each Sports Day: champions are added here once they're revealed.</div>
  {:else}
    {#each seasons as s (s.id)}
      {@const champ = champion(s.standings)}
      {@const broken = s.standings.records?.broken ?? []}
      <section class="season" aria-labelledby="season-{s.id}">
        <h2 id="season-{s.id}">Sports Day {s.year}</h2>
        {#if champ}
          <div class="champ">
            <span class="cup" aria-hidden="true">🏆</span>
            <div class="cl">
              <div class="eyebrow">Whole-school champions</div>
              <div class="cn"><span class="chip" style={chipStyle(champ.colour)}>{champ.label}</span> <span class="pts">{champ.total}<small>pts</small></span></div>
            </div>
          </div>
        {/if}
        <div class="years">
          {#each YEAR_ORDER as y (y)}
            {@const w = yearChampion(s.standings, y)}
            <div class="yr" style="--c:{YEAR_META[y]?.colour ?? '#888'}">
              <div class="yl">{YEAR_META[y]?.label ?? y}</div>
              {#if w}
                <span class="chip sm" style={chipStyle(w.colour)}>{w.label}</span>
                <span class="pts sm">{w.total}<small>pts</small></span>
              {:else}<span class="none">—</span>{/if}
            </div>
          {/each}
        </div>
        {#if broken.length}
          <h3>Records {broken.some((b) => b.kind === 'beat') ? 'broken' : 'equalled'}</h3>
          <ul class="recs">
            {#each broken as b (b.recordId + b.score)}
              {@const f = s.standings.forms[b.formId]}
              <li>
                <span class="re">{YEAR_META[b.year]?.short ?? b.year} {eventLabel(b.event)}</span>
                <span class="rm">{formatMark(b.score, b.units)}</span>
                <span class="rf">{f?.label ?? ''}</span>
                {#if b.kind === 'equal'}<span class="tag">equalled</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  {/if}
</div>

<style>
  .hof {
    min-height: 100dvh;
    max-width: 1100px;
    margin: 0 auto;
    padding: clamp(1rem, 3vw, 2.5rem);
    display: flex;
    flex-direction: column;
    gap: clamp(1rem, 2.5vh, 1.6rem);
  }
  .hh { display: flex; align-items: center; gap: clamp(0.8rem, 2vw, 1.2rem); flex-wrap: wrap; }
  .mark { height: clamp(3rem, 6vw, 4.6rem); flex: none; }
  .screen-dark { display: none; }
  :global([data-theme='dark']) .screen-dark { display: block; }
  :global([data-theme='dark']) .screen-light { display: none; }
  .ht { flex: 1; min-width: 12rem; }
  .hh h1 { margin: 0.1rem 0 0.15rem; font-size: clamp(1.9rem, 5vw, 3.2rem); line-height: 1; }
  .hh .sub { color: var(--text-muted); font-weight: 700; }
  .back {
    font-weight: 700; color: var(--text); text-decoration: none; background: var(--surface);
    border: 1px solid var(--border-strong); padding: 0.5rem 0.9rem; border-radius: var(--r-pill); min-height: 44px;
    display: inline-flex; align-items: center;
  }
  .back:hover { background: var(--surface-3); }
  .await { padding: 3rem 1rem; text-align: center; font-size: 1.15rem; color: var(--text-muted); }

  .season {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg);
    padding: clamp(0.9rem, 2vw, 1.4rem); box-shadow: var(--shadow-sm);
    display: flex; flex-direction: column; gap: 0.9rem;
  }
  .season h2 { margin: 0; font-size: clamp(1.4rem, 3vw, 2rem); }
  .season h3 { margin: 0.2rem 0 0; font-size: 1.05rem; }
  .champ {
    display: flex; align-items: center; gap: 0.9rem; padding: 0.8rem 1rem; border-radius: var(--r-md);
    border: 2px solid var(--gold); background: color-mix(in srgb, var(--gold) 10%, var(--surface));
  }
  .cup { font-size: 2rem; }
  .cn { display: flex; align-items: baseline; gap: 0.8rem; flex-wrap: wrap; margin-top: 0.2rem; }
  .chip { font-weight: 900; font-size: clamp(1.3rem, 3vw, 2rem); padding: 0.1em 0.5em; border-radius: 0.35em; line-height: 1.15; }
  .chip.sm { font-size: 1rem; }
  .pts { font-weight: 800; font-size: clamp(1.2rem, 2.6vw, 1.7rem); font-variant-numeric: tabular-nums; color: var(--heading); }
  .pts.sm { font-size: 1rem; margin-left: auto; }
  .pts small { font-size: 0.55em; font-weight: 700; color: var(--text-muted); margin-left: 0.2em; }
  .years { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 0.6rem; }
  .yr {
    display: flex; align-items: center; gap: 0.6rem; padding: 0.55rem 0.7rem; border-radius: var(--r-md);
    background: var(--surface-2); box-shadow: inset 4px 0 0 var(--c);
  }
  .yl { font-weight: 800; min-width: 4.2rem; }
  .none { color: var(--text-muted); }
  .recs { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; }
  .recs li { display: flex; gap: 0.8rem; align-items: baseline; flex-wrap: wrap; }
  .re { font-weight: 700; min-width: 9rem; }
  .rm { font-variant-numeric: tabular-nums; font-weight: 800; color: var(--gold-text); }
  .rf { color: var(--text-muted); font-weight: 600; }

  @media print {
    .back { display: none; }
    .hof { background: #fff; color: #000; padding: 0; }
    .screen-dark { display: none !important; }
    .screen-light { display: block !important; }
    .season { box-shadow: none; border-color: #666; break-inside: avoid; }
    .chip { -webkit-print-color-adjust: exact; print-color-adjust: exact; outline: 1px solid #000; }
    .rm { color: #000; }
  }
</style>
