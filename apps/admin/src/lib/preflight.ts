/**
 * Pre-flight: the morning-of checklist, checked automatically from data the admin console already
 * holds. Pure, so it's unit-tested (preflight.test.ts) and the page just renders the result.
 */

import { eventDayPhase, formatEventDate, localDateKey } from '@mgs/ui';
import type {
  Broadcast,
  Contest,
  DisplayControl,
  EventDef,
  Form,
  RecordDoc,
  ScheduleDoc,
  SeasonConfig,
  Standings,
  Submission,
} from '@mgs/config-types';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface PreflightCheck {
  id: string;
  title: string;
  status: CheckStatus;
  detail: string;
  fix?: { href: string; label: string };
}

export interface PreflightCode {
  id: string;
  areaCode: string;
  eventScope: string[];
  active: boolean;
  expiresAt?: number;
}

export interface PreflightInput {
  seasonId: string;
  dryRun: boolean;
  config: SeasonConfig | null;
  forms: Form[];
  events: EventDef[];
  contests: Contest[];
  records: RecordDoc[];
  standings: Standings | null;
  control: DisplayControl | null;
  broadcast: Broadcast | null;
  schedule: ScheduleDoc | null;
  codes: PreflightCode[];
  waiting: Submission[]; // pending + sent back
  adminCount: number;
  now: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Midnight (local) at the start of the given 'YYYY-MM-DD'. */
function dayStart(key: string): number {
  return new Date(`${key}T00:00:00`).getTime();
}

export function preflightChecks(i: PreflightInput): PreflightCheck[] {
  const out: PreflightCheck[] = [];
  const nowMs = i.now.getTime();
  const eventDate = i.schedule?.eventDate ?? null;
  const phase = eventDayPhase(eventDate, i.now);
  const todayStart = dayStart(localDateKey(i.now));

  // ---- Season ----
  if (!i.config) {
    out.push({
      id: 'season',
      title: 'Season set up',
      status: 'fail',
      detail: `Season ${i.seasonId} has no data. Reset it from Config to load the roster, contests and records.`,
      fix: { href: '/config', label: 'Config' },
    });
  } else if (i.config.status === 'archived') {
    out.push({
      id: 'season',
      title: 'Season set up',
      status: 'fail',
      detail: `Season ${i.seasonId} is archived, so nothing can be committed. The live season id needs changing (RUNBOOK, "New season").`,
    });
  } else {
    out.push({
      id: 'season',
      title: 'Season set up',
      status: i.config.status === 'locked' ? 'warn' : 'ok',
      detail:
        i.config.status === 'locked'
          ? `${i.config.label} is locked. Unlock it in Config before results come in.`
          : `${i.config.label}: ${plural(i.contests.length, 'contest')}, ${plural(i.records.length, 'record')}.`,
      fix: i.config.status === 'locked' ? { href: '/config', label: 'Config' } : undefined,
    });
  }

  if (i.dryRun) {
    out.push({
      id: 'dryrun',
      title: 'Live season, not a rehearsal',
      status: 'warn',
      detail: `You're looking at the rehearsal season "${i.seasonId}". Results here never reach the public board. Open the admin without ?season= for the real day.`,
    });
  }

  // ---- Date and timetable ----
  if (!eventDate) {
    out.push({
      id: 'date',
      title: 'Event date',
      status: 'warn',
      detail: 'No event date is set, so now/next and the overdue list run every day. Set it on the Schedule page.',
      fix: { href: '/schedule', label: 'Schedule' },
    });
  } else if (phase === 'today') {
    out.push({ id: 'date', title: 'Event date', status: 'ok', detail: `Today is Sports Day (${formatEventDate(eventDate)}).` });
  } else if (phase === 'after') {
    out.push({
      id: 'date',
      title: 'Event date',
      status: 'fail',
      detail: `The event date (${formatEventDate(eventDate)}) has passed. If Sports Day is today, correct the date on the Schedule page.`,
      fix: { href: '/schedule', label: 'Schedule' },
    });
  } else {
    const days = Math.round((dayStart(eventDate) - todayStart) / DAY_MS);
    out.push({
      id: 'date',
      title: 'Event date',
      status: days <= 1 ? 'ok' : 'warn',
      detail:
        days <= 1
          ? `Sports Day is tomorrow (${formatEventDate(eventDate)}).`
          : `Sports Day is ${formatEventDate(eventDate)}, in ${days} days. If it's actually today, correct the date on the Schedule page.`,
      fix: days <= 1 ? undefined : { href: '/schedule', label: 'Schedule' },
    });
  }

  const slots = i.schedule?.slots?.length ?? 0;
  const offset = i.schedule?.offsetMin ?? 0;
  if (!slots) {
    out.push({
      id: 'timetable',
      title: 'Timetable published',
      status: 'fail',
      detail: 'No timetable yet, so there is no now/next on the board and no overdue list in the tent.',
      fix: { href: '/schedule', label: 'Schedule' },
    });
  } else {
    out.push({
      id: 'timetable',
      title: 'Timetable published',
      status: offset !== 0 && phase !== 'today' ? 'warn' : 'ok',
      detail:
        offset !== 0 && phase !== 'today'
          ? `${plural(slots, 'slot')}, but it's still set to running ${Math.abs(offset)} min ${offset > 0 ? 'late' : 'early'}. Reset that before the first race.`
          : `${plural(slots, 'slot')}${offset ? `, running ${Math.abs(offset)} min ${offset > 0 ? 'late' : 'early'}` : ''}.`,
      fix: offset !== 0 && phase !== 'today' ? { href: '/schedule', label: 'Schedule' } : undefined,
    });
  }

  // ---- Roster ----
  const placeholders = i.forms.filter((f) => /TBC/i.test(f.code) || /TBC/i.test(f.label));
  if (!i.forms.length) {
    out.push({ id: 'roster', title: 'Forms roster', status: 'fail', detail: 'No forms loaded.', fix: { href: '/config', label: 'Config' } });
  } else if (placeholders.length) {
    out.push({
      id: 'roster',
      title: 'Forms roster',
      status: 'fail',
      detail: `${plural(placeholders.length, 'form')} still ${placeholders.length === 1 ? 'has a' : 'have'} placeholder codes (${placeholders
        .slice(0, 4)
        .map((f) => f.label)
        .join(', ')}${placeholders.length > 4 ? ', …' : ''}). Rename them in Config.`,
      fix: { href: '/config', label: 'Config' },
    });
  } else {
    out.push({ id: 'roster', title: 'Forms roster', status: 'ok', detail: `${plural(i.forms.length, 'form')}, no placeholders.` });
  }

  // ---- Station codes ----
  const endOfDay = eventDate ? dayStart(eventDate) + DAY_MS : nowMs;
  const live = i.codes.filter((c) => c.active && !(c.expiresAt && c.expiresAt < nowMs));
  const covered = new Set(live.flatMap((c) => c.eventScope));
  const uncovered = i.events.filter((e) => !covered.has(e.id));
  const expiring = live.filter((c) => c.expiresAt && c.expiresAt < endOfDay);
  if (!live.length) {
    out.push({
      id: 'codes',
      title: 'Station codes',
      status: 'fail',
      detail: 'No working station codes. Create one per station and print the QR cards.',
      fix: { href: '/access', label: 'Access codes' },
    });
  } else if (uncovered.length) {
    out.push({
      id: 'codes',
      title: 'Station codes',
      status: 'fail',
      detail: `No working code covers ${uncovered.map((e) => e.label).join(', ')}. Nobody can submit ${uncovered.length === 1 ? 'that event' : 'those events'}.`,
      fix: { href: '/access', label: 'Access codes' },
    });
  } else if (expiring.length) {
    out.push({
      id: 'codes',
      title: 'Station codes',
      status: 'warn',
      detail: `${expiring.map((c) => c.areaCode).join(', ')} ${expiring.length === 1 ? 'expires' : 'expire'} before the end of Sports Day.`,
      fix: { href: '/access', label: 'Access codes' },
    });
  } else {
    out.push({ id: 'codes', title: 'Station codes', status: 'ok', detail: `${plural(live.length, 'working code')}, covering every event.` });
  }

  // ---- Leftovers from rehearsals ----
  const committed = i.contests.filter((c) => c.status !== 'outstanding');
  const early = phase === 'before' ? committed : committed.filter((c) => (c.committedAt ?? nowMs) < todayStart);
  if (early.length && phase !== 'after') {
    out.push({
      id: 'results',
      title: 'Starts from a clean board',
      status: 'warn',
      detail: `${plural(early.length, 'result')} ${early.length === 1 ? 'was' : 'were'} committed before today, probably from a rehearsal. Reset the season if they shouldn't count.`,
      fix: { href: '/config', label: 'Config' },
    });
  } else {
    out.push({
      id: 'results',
      title: 'Starts from a clean board',
      status: 'ok',
      detail: committed.length ? `${plural(committed.length, 'result')} committed today.` : 'No results committed yet.',
    });
  }

  const stale = i.waiting.filter((s) => s.clientCreatedAt < todayStart);
  out.push(
    stale.length
      ? {
          id: 'queue',
          title: 'Review queue is clear',
          status: 'warn',
          detail: `${plural(stale.length, 'submission')} from before today ${stale.length === 1 ? 'is' : 'are'} still waiting. Delete ${stale.length === 1 ? 'it' : 'them'} so they don't get committed by mistake.`,
          fix: { href: '/queue', label: 'Review Queue' },
        }
      : {
          id: 'queue',
          title: 'Review queue is clear',
          status: 'ok',
          detail: i.waiting.length ? `${plural(i.waiting.length, 'submission')} from today waiting.` : 'Nothing waiting.',
        },
  );

  // ---- Public board ----
  const newestCommit = Math.max(0, ...i.contests.map((c) => c.committedAt ?? 0));
  if (!i.standings) {
    out.push({
      id: 'standings',
      title: 'Standings up to date',
      status: 'fail',
      detail: 'No standings computed, so the board is empty. Press Recompute on the Dashboard.',
      fix: { href: '/', label: 'Dashboard' },
    });
  } else if (newestCommit > i.standings.computedAt + 1500) {
    out.push({
      id: 'standings',
      title: 'Standings up to date',
      status: 'fail',
      detail: 'A result has committed since the standings were last worked out. Press Recompute on the Dashboard.',
      fix: { href: '/', label: 'Dashboard' },
    });
  } else {
    out.push({ id: 'standings', title: 'Standings up to date', status: 'ok', detail: 'The board matches the committed results.' });
  }

  const mode = i.control?.mode ?? 'live';
  out.push(
    mode === 'live'
      ? { id: 'display', title: 'Board is live', status: 'ok', detail: 'The public board updates as results commit.' }
      : {
          id: 'display',
          title: 'Board is live',
          status: 'warn',
          detail: `The public board is on ${mode === 'suspense' ? 'Suspense (results hidden)' : 'the champions reveal'}. Go Live on the Dashboard before the first race.`,
          fix: { href: '/', label: 'Dashboard' },
        },
  );

  if (i.broadcast?.active && i.broadcast.message) {
    out.push({
      id: 'broadcast',
      title: 'No old message to prefects',
      status: 'warn',
      detail: `Prefects' phones still show "${i.broadcast.message}". Clear it on the Dashboard if it's from a rehearsal.`,
      fix: { href: '/', label: 'Dashboard' },
    });
  }

  // ---- People ----
  out.push(
    i.adminCount >= 2
      ? { id: 'admins', title: 'More than one admin', status: 'ok', detail: `${plural(i.adminCount, 'admin')} can commit results.` }
      : {
          id: 'admins',
          title: 'More than one admin',
          status: 'warn',
          detail: 'Only one person can commit results. Add a second admin in case you are needed elsewhere.',
          fix: { href: '/admins', label: 'Admins' },
        },
  );

  return out;
}

export function preflightSummary(checks: PreflightCheck[]): { fail: number; warn: number; ok: number } {
  return {
    fail: checks.filter((c) => c.status === 'fail').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    ok: checks.filter((c) => c.status === 'ok').length,
  };
}
