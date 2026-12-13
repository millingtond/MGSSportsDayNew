import { describe, expect, it } from 'vitest';
import { checkDrafts, hhmmToMinutes, minutesToHHMM, toDrafts, blankDraft } from './schedule-edit';
import type { ScheduleSlot } from '@mgs/config-types';

const SLOTS: ScheduleSlot[] = [
  { time: 9 * 60 + 30, label: '200m · Year 7 · A', kind: 'track', year: 'Y7', contestIds: ['Y7__200m__A'] },
  { time: 9 * 60, label: '100m · Year 7 · A', kind: 'track', year: 'Y7', contestIds: ['Y7__100m__A'] },
  { time: 12 * 60, label: 'Lunch', kind: 'info' },
];
const ALL = ['Y7__100m__A', 'Y7__200m__A'];

describe('timetable editing', () => {
  it('converts times both ways', () => {
    expect(minutesToHHMM(9 * 60 + 5)).toBe('09:05');
    expect(hhmmToMinutes('14:30')).toBe(870);
    expect(hhmmToMinutes('9:05')).toBe(545);
    expect(hhmmToMinutes('24:00')).toBeNull();
    expect(hhmmToMinutes('noon')).toBeNull();
  });

  it('round-trips an untouched timetable, in time order', () => {
    const r = checkDrafts(toDrafts(SLOTS), ALL);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.slots).toEqual([...SLOTS].sort((a, b) => a.time - b.time));
  });

  it('moves a race, re-sorting on save', () => {
    const d = toDrafts(SLOTS);
    d[0]!.time = '13:15'; // the 100m, after lunch
    const r = checkDrafts(d, ALL);
    expect(r.slots.map((s) => s.label)).toEqual(['200m · Year 7 · A', 'Lunch', '100m · Year 7 · A']);
    expect(r.slots[2]!.time).toBe(13 * 60 + 15);
  });

  it('refuses a row with no name or a bad time', () => {
    const d = [...toDrafts(SLOTS), blankDraft()];
    expect(checkDrafts(d, ALL).errors).toEqual([expect.stringMatching(/Row 4 .*name/)]);
    d[3]!.label = 'Prize giving';
    d[3]!.time = '25:00';
    expect(checkDrafts(d, ALL).errors).toEqual([expect.stringMatching(/Row 4: "25:00"/)]);
    expect(checkDrafts([], ALL).errors).toEqual(['The timetable needs at least one row.']);
  });

  it('warns about a race on twice, one left off, and drops unknown ones', () => {
    const d = toDrafts(SLOTS);
    d[1]!.contestIds = ['Y7__100m__A', 'Y9__nope__A'];
    const r = checkDrafts(d, ALL, (c) => c.replace(/__/g, ' '));
    expect(r.errors).toEqual([]);
    expect(r.warnings.join('\n')).toMatch(/Y9__nope__A isn't a race/);
    expect(r.warnings.join('\n')).toMatch(/more than once: Y7 100m A/);
    expect(r.warnings.join('\n')).toMatch(/1 race is not on the timetable.*Y7 200m A/);
  });

  it('sets the year from the races, and only when they agree', () => {
    const d = toDrafts([{ time: 600, label: 'Mixed 800m', kind: 'track', contestIds: ['Y7__800m__A', 'Y8__800m__A'] }]);
    expect(checkDrafts(d, ['Y7__800m__A', 'Y8__800m__A']).slots[0]!.year).toBeUndefined();
    d[0]!.contestIds = ['Y8__800m__A'];
    expect(checkDrafts(d, ['Y7__800m__A', 'Y8__800m__A']).slots[0]!.year).toBe('Y8');
  });
});
