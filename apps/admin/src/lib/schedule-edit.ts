/**
 * Editing the day's timetable in the admin (Schedule → Edit timetable). Pure helpers, so the
 * rules about what makes a valid timetable are unit-tested (schedule-edit.test.ts).
 */
import type { ScheduleKind, ScheduleSlot } from '@mgs/config-types';

export const KINDS: { id: ScheduleKind; label: string }[] = [
  { id: 'track', label: 'Track' },
  { id: 'field', label: 'Field' },
  { id: 'relay', label: 'Relay' },
  { id: 'info', label: 'Other (lunch, prizes…)' },
];

/** A slot being edited: the time as 'HH:MM' for the time input, and a stable key for the list. */
export interface DraftSlot {
  key: string;
  time: string;
  label: string;
  kind: ScheduleKind;
  area: string;
  contestIds: string[];
}

let seq = 0;
const nextKey = () => `s${++seq}`;

export function minutesToHHMM(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** 'HH:MM' → minutes since midnight, or null if it isn't a valid time of day. */
export function hhmmToMinutes(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  return h < 24 && mm < 60 ? h * 60 + mm : null;
}

export function toDrafts(slots: ScheduleSlot[]): DraftSlot[] {
  return [...slots]
    .sort((a, b) => a.time - b.time)
    .map((s) => ({
      key: nextKey(),
      time: minutesToHHMM(s.time),
      label: s.label,
      kind: s.kind,
      area: s.area ?? '',
      contestIds: [...(s.contestIds ?? [])],
    }));
}

export function blankDraft(after?: DraftSlot): DraftSlot {
  const t = after ? hhmmToMinutes(after.time) : null;
  return { key: nextKey(), time: minutesToHHMM(t != null ? t + 10 : 9 * 60), label: '', kind: 'info', area: '', contestIds: [] };
}

export interface DraftCheck {
  slots: ScheduleSlot[]; // what would be saved, in time order
  errors: string[]; // these block saving
  warnings: string[]; // shown, but saving is allowed
}

/**
 * Turn the drafts back into slots, checking them. `contestIds` is every contest in the season, so
 * a race attached twice, or one not on the timetable at all, can be pointed out.
 */
export function checkDrafts(drafts: DraftSlot[], contestIds: string[], label: (cid: string) => string = (c) => c): DraftCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const known = new Set(contestIds);
  const seen = new Map<string, number>();
  const slots: ScheduleSlot[] = [];

  drafts.forEach((d, i) => {
    const n = i + 1;
    const time = hhmmToMinutes(d.time);
    const name = d.label.trim();
    if (time == null) errors.push(`Row ${n}: "${d.time}" isn't a time of day.`);
    if (!name) errors.push(`Row ${n}${time != null ? ` (${minutesToHHMM(time)})` : ''}: give it a name.`);
    const ids = [...new Set(d.contestIds)].filter((c) => {
      if (known.has(c)) return true;
      warnings.push(`Row ${n}: ${c} isn't a race this season, so it was dropped.`);
      return false;
    });
    for (const c of ids) seen.set(c, (seen.get(c) ?? 0) + 1);
    if (time == null || !name) return;
    const year = ids[0]?.split('__')[0];
    const slot: ScheduleSlot = { time, label: name.slice(0, 80), kind: d.kind };
    if (year && ids.every((c) => c.startsWith(`${year}__`))) slot.year = year;
    if (d.area.trim()) slot.area = d.area.trim().slice(0, 60);
    if (ids.length) slot.contestIds = ids;
    slots.push(slot);
  });

  const twice = [...seen].filter(([, k]) => k > 1).map(([c]) => label(c));
  if (twice.length) warnings.push(`On the timetable more than once: ${twice.join(', ')}.`);
  const missing = contestIds.filter((c) => !seen.has(c));
  if (missing.length && missing.length < contestIds.length) {
    warnings.push(
      `${missing.length} race${missing.length === 1 ? ' is' : 's are'} not on the timetable, so ${missing.length === 1 ? 'it' : 'they'} can't show as overdue: ${missing
        .slice(0, 6)
        .map(label)
        .join(', ')}${missing.length > 6 ? ', …' : ''}.`,
    );
  }
  if (!slots.length && !errors.length) errors.push('The timetable needs at least one row.');

  slots.sort((a, b) => a.time - b.time);
  return { slots, errors, warnings };
}
