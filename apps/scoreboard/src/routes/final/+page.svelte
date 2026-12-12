<script lang="ts">
  import { displayYear } from '@mgs/firebase';
  import { onMount } from 'svelte';
  import { sortByPos, chipStyle } from '@mgs/ui';
  import { season, startSeason, allForms, formsForYear, YEAR_ORDER, YEAR_META } from '$lib/season.svelte';
  import Crest from '$lib/components/Crest.svelte';
  import SuspenseScreen from '$lib/components/SuspenseScreen.svelte';
  import { isKioskDisplay, setTheme } from '$lib/theme';

  onMount(() => startSeason());

  // Paper on a laptop and in print; Midnight on the projector or while results are sealed.
  const kiosk = isKioskDisplay();

  const std = $derived(season.standings);
  const mode = $derived(season.control?.mode ?? 'live');
  $effect(() => setTheme(kiosk || mode === 'suspense'));
  const overall = $derived(std ? sortByPos(allForms(std), 'schoolPos').slice(0, 3) : []);
  const hasResults = $derived((overall[0]?.total ?? 0) > 0);
  function yearPodium(y: string) {
    return std ? sortByPos(formsForYear(std, y), 'yearPos').slice(0, 3) : [];
  }
</script>

<svelte:head><title>Final Results — MGS Sports Day {displayYear()}</title></svelte:head>

{#if mode === 'suspense'}
  <SuspenseScreen message={season.control?.message} />
{:else}
  <div class="final">
    <header class="fh">
      <span class="mark screen-dark"><Crest decorative /></span>
      <span class="mark screen-light"><Crest variant="colour" decorative /></span>
      <div class="ht">
        <div class="eyebrow">Manchester Grammar School</div>
        <h1>Final Results</h1>
        <div class="sub">MGS Sports Day {displayYear()}{#if mode !== 'revealed' && hasResults}{' · provisional'}{/if}</div>
      </div>
      <button class="print" onclick={() => window.print()} title="Print this sheet">🖨 Print</button>
    </header>

    {#if !std || !season.ready}
      <div class="await">Loading…</div>
    {:else if !hasResults}
      <div class="await">Awaiting the first results…</div>
    {:else}
      <div class="years">
        {#each YEAR_ORDER as y (y)}
          {@const podium = yearPodium(y)}
          <section class="ybox" style="--c:{YEAR_META[y]?.colour ?? '#888'}">
            <h2>{YEAR_META[y]?.label ?? y}</h2>
            <ol>
              {#each podium as f, i (f.formId)}
                <li>
                  <span class="m m{i + 1}">{i + 1}</span>
                  <span class="chip" style={chipStyle(f.colour)}>{f.label}</span>
                  <span class="pts">{f.total}<small>pts</small></span>
                </li>
              {/each}
              {#if !podium.length}<li class="none">—</li>{/if}
            </ol>
          </section>
        {/each}
      </div>

      <section class="overall">
        <h2><span aria-hidden="true">🏆</span> Overall — Whole-School Champions</h2>
        <ol>
          {#each overall as f, i (f.formId)}
            <li>
              <span class="m m{i + 1}">{i + 1}</span>
              <span class="chip" style={chipStyle(f.colour)}>{f.label}</span>
              <span class="pts">{f.total}<small>pts</small></span>
            </li>
          {/each}
        </ol>
      </section>
    {/if}
  </div>
{/if}

<style>
  .final {
    min-height: 100dvh;
    padding: clamp(1rem, 3vw, 2.5rem);
    display: flex;
    flex-direction: column;
    gap: clamp(1rem, 2.5vh, 1.8rem);
    max-width: 1500px;
    margin: 0 auto;
  }
  .fh { display: flex; align-items: center; gap: clamp(0.8rem, 2vw, 1.2rem); }
  .mark { height: clamp(3rem, 6vw, 4.8rem); flex: none; }
  /* White shield on Midnight, full colour on Paper (and in print). */
  .screen-dark { display: none; }
  :global([data-theme='dark']) .screen-dark { display: block; }
  :global([data-theme='dark']) .screen-light { display: none; }
  .ht { flex: 1; min-width: 0; }
  .fh h1 { margin: 0.1rem 0 0.15rem; font-size: clamp(1.9rem, 5vw, 3.4rem); line-height: 1; }
  .fh .sub { font-size: clamp(0.9rem, 2vw, 1.25rem); color: var(--text-muted); font-weight: 700; }
  .print {
    flex: none; appearance: none; cursor: pointer; font-weight: 800; font-size: 0.95rem;
    color: var(--text); background: var(--surface); border: 1px solid var(--border-strong);
    padding: 0.5rem 0.95rem; border-radius: var(--r-pill); min-height: 44px;
  }
  .print:hover { background: var(--surface-3); }
  .await { flex: 1; display: grid; place-items: center; font-size: 1.4rem; color: var(--text-muted); }

  .years { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(0.8rem, 2vw, 1.4rem); flex: 1; }
  @media (max-width: 820px) { .years { grid-template-columns: 1fr; } }

  .ybox {
    background: var(--surface); border: 1px solid var(--border);
    border-top: 5px solid var(--c); border-radius: var(--r-lg);
    padding: clamp(0.7rem, 1.6vw, 1.1rem) clamp(0.9rem, 2vw, 1.4rem); display: flex; flex-direction: column; gap: 0.4rem;
    box-shadow: var(--shadow-sm);
  }
  .ybox h2, .overall h2 { margin: 0 0 0.3rem; font-size: clamp(1.2rem, 2.4vw, 1.8rem); }
  ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
  li { display: flex; align-items: center; gap: clamp(0.6rem, 1.4vw, 1rem); }
  li.none { color: var(--text-muted); }
  .m {
    flex: none; width: clamp(1.7rem, 3.4vw, 2.4rem); height: clamp(1.7rem, 3.4vw, 2.4rem); border-radius: 50%;
    display: inline-grid; place-items: center; font-weight: 900; font-size: clamp(0.9rem, 1.8vw, 1.25rem); color: var(--mgs-ink);
    box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.5);
  }
  .m1 { background: var(--medal-gold); }
  .m2 { background: var(--medal-silver); }
  .m3 { background: var(--medal-bronze); }
  .chip {
    font-weight: 900; font-size: clamp(1.1rem, 2.6vw, 1.9rem); padding: 0.12em 0.5em; border-radius: 0.35em;
    line-height: 1.15;
  }
  .pts { margin-left: auto; font-weight: 800; font-size: clamp(1.1rem, 2.6vw, 1.9rem); font-variant-numeric: tabular-nums; color: var(--heading); }
  .pts small { font-size: 0.5em; font-weight: 700; color: var(--text-muted); margin-left: 0.2em; }

  .overall {
    background: var(--surface); border: 2px solid var(--gold); border-radius: var(--r-lg);
    padding: clamp(0.8rem, 1.8vw, 1.3rem) clamp(1rem, 2.2vw, 1.6rem);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--gold) 18%, transparent);
  }
  .overall li { gap: clamp(0.8rem, 1.8vw, 1.3rem); }
  .overall .chip, .overall .pts { font-size: clamp(1.4rem, 3.4vw, 2.6rem); }
  .overall .m { width: clamp(2.1rem, 4.2vw, 3rem); height: clamp(2.1rem, 4.2vw, 3rem); font-size: clamp(1.1rem, 2.2vw, 1.6rem); }

  /* Print: a clean black-and-white sheet. Chips keep their fill (exact) and get a black
     outline so they still read on a greyscale printer; the full-colour crest heads it. */
  @media print {
    .print { display: none; }
    .final { background: #fff; color: #000; min-height: auto; padding: 0; }
    .screen-dark { display: none !important; }
    .screen-light { display: block !important; }
    .fh h1, .ybox h2, .overall h2, .pts { color: #000; }
    .fh .sub, .pts small, .eyebrow { color: #333; }
    .ybox, .overall { background: #fff; border-color: #666; box-shadow: none; break-inside: avoid; }
    .ybox { border-top: 5px solid #000; }
    .overall { border: 2px solid #000; }
    .chip, .m { -webkit-print-color-adjust: exact; print-color-adjust: exact; outline: 1px solid #000; }
  }
</style>
