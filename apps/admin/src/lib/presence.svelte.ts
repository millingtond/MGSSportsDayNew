/**
 * Review presence: a soft lock so two tent laptops don't work the same result at once. While an
 * admin has a result open (amending it in the queue, confirming a commit, editing a contest) this
 * writes { name, doing, at } under reviewing/{season}.{contestId}.{uid}, refreshed every 20s and
 * removed when they're done. Everyone else sees "Sam is amending this". It never blocks anything:
 * the commit gate's version check is what actually stops a lost update.
 */
import { doc, setDoc, updateDoc, deleteField } from 'firebase/firestore';
import { getDb, getAuthInstance, paths } from '@mgs/firebase';
import type { ReviewActivity, ReviewPresence, ReviewingDoc } from '@mgs/config-types';
import { data } from './data.svelte';

export const PRESENCE_STALE_MS = 60_000;
const HEARTBEAT_MS = 20_000;

/** Other admins currently on this contest (fresh heartbeats only), newest first. */
export function othersOn(reviewing: ReviewingDoc | null, contestId: string, myUid: string | undefined, now: number): ReviewPresence[] {
  const here = reviewing?.[contestId] ?? {};
  return Object.entries(here)
    .filter(([uid, p]) => uid !== myUid && p && now - p.at < PRESENCE_STALE_MS)
    .map(([, p]) => p)
    .sort((a, b) => b.at - a.at);
}

/** "Sam is amending this" / "Sam and Alex are looking at this". */
export function presenceText(others: ReviewPresence[]): string {
  if (!others.length) return '';
  if (others.length === 1) return `${others[0]!.name} is ${others[0]!.doing} this`;
  return `${others.map((o) => o.name).join(' and ')} are working on this`;
}

/** Reactive view for components: who else is on `contestId`. */
export function useOthers(contestId: string | null | undefined): ReviewPresence[] {
  if (!contestId) return [];
  return othersOn(data.reviewing, contestId, getAuthInstance().currentUser?.uid, data.nowMs);
}

function me(): { uid: string; name: string } | null {
  const u = getAuthInstance().currentUser;
  return u ? { uid: u.uid, name: u.displayName || u.email || 'Another admin' } : null;
}

/**
 * Mark this admin as working on `contestId`. Returns a release function; call it when done.
 * Failures are ignored: presence is a courtesy, never a reason to stop the tent working.
 */
export function claim(contestId: string, doing: ReviewActivity): () => void {
  const who = me();
  if (!who || !contestId) return () => {};
  const ref = doc(getDb(), paths.reviewing());
  const beat = () =>
    setDoc(ref, { [contestId]: { [who.uid]: { name: who.name, doing, at: Date.now() } } }, { merge: true }).catch(() => {});
  void beat();
  const timer = setInterval(beat, HEARTBEAT_MS);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearInterval(timer);
    window.removeEventListener('pagehide', release);
    void updateDoc(ref, { [`${contestId}.${who.uid}`]: deleteField() }).catch(() => {});
  };
  window.addEventListener('pagehide', release);
  return release;
}
