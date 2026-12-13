import { describe, expect, it } from 'vitest';
import { preflightChecks, preflightSummary, type PreflightInput } from './preflight';
import type { Contest, EventDef, Form, ScheduleDoc, SeasonConfig, Standings, Submission } from '@mgs/config-types';

const NOW = new Date('2027-07-01T08:30:00'); // the morning of Sports Day
const ev = (id: string): EventDef => ({ id, label: id, discipline: 'track', strings: ['A'], isRelay: false, recordUnits: 'second', order: 0 });
const form = (id: string, code = id): Form => ({ id, year: 'Y7', code, label: code, colour: '#000', order: 0 });
const contest = (id: string, status: Contest['status'], committedAt: number | null = null): Contest => ({
  id, year: 'Y7', event: '100m', string: 'A', isRelay: false, status, version: 1, placements: [], committedBy: null, committedAt, voidReason: null,
});

function ready(over: Partial<PreflightInput> = {}): PreflightInput {
  return {
    seasonId: '2027',
    dryRun: false,
    config: { id: '2027', label: 'MGS Sports Day 2027', status: 'active' } as SeasonConfig,
    forms: [form('Y7-A', '7A'), form('Y7-B', '7B')],
    events: [ev('100m'), ev('shot')],
    contests: [contest('c1', 'outstanding')],
    records: [],
    standings: { computedAt: NOW.getTime() - 60_000 } as Standings,
    control: { mode: 'live' } as never,
    broadcast: null,
    schedule: { seasonId: '2027', offsetMin: 0, eventDate: '2027-07-01', slots: [{ time: 540, label: 'x', kind: 'track' }] } as ScheduleDoc,
    codes: [
      { id: 'a', areaCode: 'Track', eventScope: ['100m'], active: true },
      { id: 'b', areaCode: 'Field', eventScope: ['shot'], active: true, expiresAt: new Date('2027-07-02T12:00:00').getTime() },
    ],
    waiting: [],
    adminCount: 2,
    now: NOW,
    ...over,
  };
}
const byId = (over: Partial<PreflightInput>) => Object.fromEntries(preflightChecks(ready(over)).map((c) => [c.id, c]));

describe('pre-flight', () => {
  it('a ready morning is all green', () => {
    const checks = preflightChecks(ready());
    expect(checks.filter((c) => c.status !== 'ok')).toEqual([]);
    expect(preflightSummary(checks)).toMatchObject({ fail: 0, warn: 0 });
  });

  it('flags a missing timetable, a past date and a leftover running-late offset', () => {
    expect(byId({ schedule: null }).timetable!.status).toBe('fail');
    expect(byId({ schedule: { ...ready().schedule!, eventDate: '2027-06-30' } }).date!.status).toBe('fail');
    const dayBefore = new Date('2027-06-30T16:00:00');
    const c = byId({ now: dayBefore, schedule: { ...ready().schedule!, offsetMin: 10 } });
    expect(c.date!.status).toBe('ok'); // tomorrow
    expect(c.timetable!.status).toBe('warn');
    expect(byId({ now: new Date('2027-06-20T09:00:00') }).date!.status).toBe('warn');
  });

  it('fails when an event has no working code, and warns when a code expires before the day ends', () => {
    const off = byId({ codes: [{ id: 'a', areaCode: 'Track', eventScope: ['100m'], active: true }, { id: 'b', areaCode: 'Field', eventScope: ['shot'], active: false }] });
    expect(off.codes!.status).toBe('fail');
    expect(off.codes!.detail).toContain('shot');
    const expired = byId({ codes: [{ id: 'a', areaCode: 'All', eventScope: ['100m', 'shot'], active: true, expiresAt: NOW.getTime() - 1 }] });
    expect(expired.codes!.status).toBe('fail');
    const soon = byId({ codes: [{ id: 'a', areaCode: 'All', eventScope: ['100m', 'shot'], active: true, expiresAt: new Date('2027-07-01T13:00:00').getTime() }] });
    expect(soon.codes!.status).toBe('warn');
  });

  it('catches placeholder forms, rehearsal leftovers, stale standings and a hidden board', () => {
    expect(byId({ forms: [form('Y9-TBC1', 'TBC1')] }).roster!.status).toBe('fail');
    const yesterday = new Date('2027-06-30T15:00:00').getTime();
    expect(byId({ contests: [contest('c1', 'committed', yesterday)] }).results!.status).toBe('warn');
    expect(byId({ contests: [contest('c1', 'committed', NOW.getTime() - 1000)] }).results!.status).toBe('ok');
    expect(byId({ contests: [contest('c1', 'committed', NOW.getTime())], standings: { computedAt: NOW.getTime() - 10_000 } as Standings }).standings!.status).toBe('fail');
    expect(byId({ control: { mode: 'suspense' } as never }).display!.status).toBe('warn');
    expect(byId({ waiting: [{ clientCreatedAt: yesterday } as Submission] }).queue!.status).toBe('warn');
  });

  it('warns on a rehearsal season, a lingering prefect message and a single admin', () => {
    const c = byId({ dryRun: true, seasonId: '2027-dryrun', broadcast: { active: true, message: 'Test' } as never, adminCount: 1 });
    expect(c.dryrun!.status).toBe('warn');
    expect(c.broadcast!.status).toBe('warn');
    expect(c.admins!.status).toBe('warn');
  });
});
