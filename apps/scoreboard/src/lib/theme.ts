/**
 * Scoreboard theming. The board is light ("Paper") on phones and laptops, and dark
 * ("Midnight") on the projector kiosk and during the Suspense/Reveal moments, where a dark
 * room and a big screen want it. app.html runs the same kiosk test inline before first
 * paint, so a projector never flashes light on load — keep the two in step.
 */
import { browser } from '$app/environment';

/** True for the projector: ?kiosk, or a ≥1920px-wide mouse-only display. */
export function isKioskDisplay(): boolean {
  if (!browser) return false;
  return (
    new URLSearchParams(location.search).has('kiosk') ||
    (window.innerWidth >= 1920 && window.matchMedia('(pointer: fine)').matches && !('ontouchstart' in window))
  );
}

export function setTheme(dark: boolean): void {
  if (!browser) return;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
