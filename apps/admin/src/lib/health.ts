/**
 * Tent health: one row per station access code, worked out entirely from data the admin
 * already reads (access codes, this season's submissions, contests, the schedule). No names —
 * stations are identified by their area and events.
 */
import { toMillis, type Contest, type ScheduleDoc, type Submission } from '@mgs/config-types';
import { overdueSlots } from '@mgs/ui';
import type { AccessCodeDoc } from './data.svelte';

/** Silence after which a station that still has races to send is flagged. */
export const QUIET_MIN = 20;

export type StationStatus = 'off' | 'expired' | 'overdue' | 'quiet' | 'unused' | 'ok';

export interface StationHealth {
  id: string;
  areaCode: string;
  eventScope: string[];
  status: StationStatus;
  /** Why the status was given, in a sentence the tent can act on. */
  reason: string;
  phones: number;
  maxPhones: number;
  results: number;
  /** When the station's newest result reached the server (or was entered, for older results). */
  lastHeard: number | null;
  /** How long results sat on the phone before reaching the server, in ms. */
  delayMedian: number | null;
  delayWorst: number | null;
  /** Contests in this station's events that are overdue on the schedule. */
  overdue: { contestId: string; minsLate: number }[];
  /** Contests in this station's events that still have no committed result. */
  outstanding: number;
}

export interface HealthInput {
  codes: AccessCodeDoc[];
  submissions: Submission[]; // every status, this season
  contests: Contest[];
  pendingContestIds: Set<string>; // contests with a result waiting in the review queue
  schedule: ScheduleDoc | null;
  isEventDay: boolean;
  nowMs: number;
  nowMin: number; // local minutes since midnight
}

const ORDER: Record<StationStatus, number> = { overdue: 0, quiet: 1, off: 2, expired: 3, unused: 4, ok: 5 };

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const eventOf = (contestId: string): string => contestId.split('__')[1] ?? '';

export function stationHealth(input: HealthInput): StationHealth[] {
  const { codes, submissions, contests, pendingContestIds, schedule, isEventDay, nowMs, nowMin } = input;

  // Waiting on the station: no committed result and nothing in the review queue for it.
  const statusOf = new Map(contests.map((c) => [c.id, c.status]));
  const waitingOnStation = (cid: string) => statusOf.get(cid) === 'outstanding' && !pendingContestIds.has(cid);
  const overdueAll =
    isEventDay && schedule?.slots?.length ? overdueSlots(schedule.slots, schedule.offsetMin ?? 0, nowMin, waitingOnStation) : [];

  const rows = codes.map((code): StationHealth => {
    const scope = new Set(code.eventScope ?? []);
    const mine = submissions.filter((s) => s.attribution?.codeId === code.id);
    let lastHeard: number | null = null;
    const delays: number[] = [];
    for (const s of mine) {
      const synced = toMillis(s.syncedAt);
      const at = synced ?? s.clientCreatedAt ?? null;
      if (at != null && (lastHeard == null || at > lastHeard)) lastHeard = at;
      if (synced != null && s.clientCreatedAt) delays.push(Math.max(0, synced - s.clientCreatedAt));
    }

    const overdue: StationHealth['overdue'] = [];
    for (const o of overdueAll) {
      for (const cid of o.outstanding) if (scope.has(eventOf(cid))) overdue.push({ contestId: cid, minsLate: o.minsLate });
    }
    const outstanding = contests.filter((c) => scope.has(c.event) && waitingOnStation(c.id)).length;

    const expired = !!code.expiresAt && code.expiresAt < nowMs;
    const quietFor = lastHeard != null ? Math.round((nowMs - lastHeard) / 60_000) : null;
    let status: StationStatus;
    let reason: string;
    if (code.active === false) {
      status = 'off';
      reason = 'Switched off: its phones cannot send results.';
    } else if (expired) {
      status = 'expired';
      reason = 'The code has expired: no new phone can join with it.';
    } else if (overdue.length) {
      status = 'overdue';
      reason = `${overdue.length} race${overdue.length === 1 ? ' is' : 's are'} overdue on the schedule with no result in.`;
    } else if (!mine.length && !code.mints) {
      status = 'unused';
      reason = 'No phone has joined with this code yet.';
    } else if (isEventDay && outstanding > 0 && quietFor != null && quietFor >= QUIET_MIN) {
      status = 'quiet';
      reason = `Nothing for ${quietFor} min, with ${outstanding} race${outstanding === 1 ? '' : 's'} still to come.`;
    } else {
      status = 'ok';
      reason = outstanding ? `${outstanding} race${outstanding === 1 ? '' : 's'} still to come.` : 'All its races are in.';
    }

    return {
      id: code.id,
      areaCode: code.areaCode,
      eventScope: code.eventScope ?? [],
      status,
      reason,
      phones: code.mints ?? 0,
      maxPhones: code.maxMints ?? 0,
      results: mine.length,
      lastHeard,
      delayMedian: median(delays),
      delayWorst: delays.length ? Math.max(...delays) : null,
      overdue,
      outstanding,
    };
  });

  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.areaCode.localeCompare(b.areaCode));
}

/** 2_400 → '2s', 95_000 → '1m 35s', 4_000_000 → '1h 7m'. */
export function formatDuration(ms: number | null): string {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
