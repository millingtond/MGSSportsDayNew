<script lang="ts">
  import { displayYear } from '@mgs/firebase';
  import Crest from './Crest.svelte';
  let { message = null, notice = null }: { message?: string | null; notice?: string | null } = $props();
</script>

<div class="suspense">
  <div class="halo"></div>
  <div class="crest"><Crest decorative /></div>
  <p class="kicker">Manchester Grammar School · Sports Day {displayYear()}</p>
  <div class="lock">🔒</div>
  <h1>{message ?? 'Scores under wraps'}</h1>
  <p class="lead">We're keeping the latest results a secret for a moment…</p>
  <p class="sub">Stay tuned — back live shortly!</p>
  <div class="notice-slot" role="status" aria-live="polite">
    {#if notice}<p class="notice"><span>📣 Notice</span> {notice}</p>{/if}
  </div>
  <div class="dots"><span></span><span></span><span></span></div>
</div>

<style>
  .suspense {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 0.6rem;
    padding: max(2rem, env(safe-area-inset-top)) max(2rem, env(safe-area-inset-right))
      max(2rem, env(safe-area-inset-bottom)) max(2rem, env(safe-area-inset-left));
    position: relative;
    overflow: hidden;
  }
  .halo {
    position: absolute;
    width: min(80vmin, 620px);
    aspect-ratio: 1;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--gold) 26%, transparent), transparent 62%);
    animation: breathe 4s var(--ease-out) infinite;
    z-index: 0;
  }
  .crest { height: clamp(48px, 8vh, 84px); z-index: 1; }
  .kicker {
    z-index: 1; margin: 0 0 0.6rem;
    font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;
    font-size: clamp(0.7rem, 1.6vw, 0.95rem); color: var(--mgs-stone);
    text-wrap: balance;
  }
  .lock {
    font-size: clamp(4rem, 14vw, 9rem);
    z-index: 1;
    filter: drop-shadow(0 10px 30px rgba(0, 0, 0, 0.5));
    animation: float 3.5s ease-in-out infinite;
  }
  h1 {
    z-index: 1;
    font-size: clamp(2rem, 7vw, 4.5rem);
    color: #fff;
    max-width: 100%;
    overflow-wrap: anywhere;
    word-break: break-word;
    hyphens: auto;
  }
  .lead { z-index: 1; font-size: clamp(1.1rem, 3vw, 1.8rem); font-weight: 600; color: var(--text); }
  .sub { z-index: 1; color: var(--text-muted); font-size: clamp(0.9rem, 2vw, 1.15rem); }
  .dots { display: flex; gap: 0.5rem; margin-top: 1rem; z-index: 1; }
  .dots span { width: 12px; height: 12px; border-radius: 50%; background: var(--mgs-lime); animation: blink 1.4s infinite both; }
  .dots span:nth-child(2) { animation-delay: 0.2s; }
  .dots span:nth-child(3) { animation-delay: 0.4s; }
  @keyframes breathe { 0%, 100% { transform: scale(0.92); opacity: 0.6; } 50% { transform: scale(1.05); opacity: 1; } }
  @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-14px); } }
  @keyframes blink { 0%, 80%, 100% { opacity: 0.25; transform: scale(0.8); } 40% { opacity: 1; transform: scale(1); } }

  .notice-slot { z-index: 1; }
  .notice {
    margin: 0.8rem 0 0; padding: 0.6rem 1.1rem; max-width: 40rem;
    border-radius: var(--r-md); border: 1px solid rgba(255, 255, 255, 0.35);
    background: rgba(255, 255, 255, 0.08); color: #fff;
    font-weight: 800; font-size: clamp(1rem, 2.4vw, 1.5rem); overflow-wrap: anywhere;
  }
  .notice span {
    display: block; font-size: 0.7em; letter-spacing: 0.1em; text-transform: uppercase; color: var(--mgs-stone);
  }
</style>
