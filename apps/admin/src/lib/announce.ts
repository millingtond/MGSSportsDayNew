/**
 * Turns a committed result into words for the PA announcer. Pure functions over the data the
 * admin console already holds; nothing here writes anything. Form codes only, never names.
 */
import type { Contest, EventDef, Form, RecordDoc, Standings } from '@mgs/config-types';
import { formatMark, sortByPos } from '@mgs/ui';

const ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];

/** '9AAG/PH' -> '9 A A G, P H' unless the roster gives a pronunciation. */
export function sayForm(f: Pick<Form, 'label' | 'pronounce'> | undefined, fallback = ''): string {
  if (!f) return fallback;
  const custom = f.pronounce?.trim();
  if (custom) return custom;
  const m = /^(\d+)(.*)$/.exec(f.label.trim());
  const [num, rest] = m ? [m[1]!, m[2]!] : ['', f.label];
  const letters = rest
    .split('/')
    .map((part) => part.replace(/[^A-Za-z0-9]/g, '').split('').join(' '))
    .filter(Boolean)
    .join(', ');
  return [num, letters].filter(Boolean).join(' ');
}

/** '100m' -> '100 metres', '4×200m Relay' -> '4 by 200 metres relay'. */
export function sayEvent(label: string): string {
  return label
    .replace(/×/g, ' by ')
    .replace(/(\d+)\s*m\b/g, '$1 metres')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface Script {
  heading: string; // 'Year 9 · 100m · A race'
  lines: string[]; // what to read, in order
  podium: { position: number; form: Form | undefined; formId: string }[];
  correction: boolean;
}

export function buildScript(
  c: Contest,
  ctx: { forms: Form[]; events: EventDef[]; records: RecordDoc[]; standings: Standings | null },
): Script {
  const yearLabel = `Year ${c.year.replace('Y', '')}`;
  const ev = ctx.events.find((e) => e.id === c.event);
  const evLabel = ev?.label ?? c.event;
  const oneRace = (ev?.strings.length ?? 1) <= 1;
  const formOf = (id: string) => ctx.forms.find((f) => f.id === id);
  const correction = (c.version ?? 1) > 1;

  const heading = [yearLabel, evLabel, oneRace ? null : `${c.string} race`].filter(Boolean).join(' · ');
  const lines: string[] = [];
  lines.push(
    `${correction ? 'A correction to an earlier result. ' : ''}${yearLabel}, ${sayEvent(evLabel)}${oneRace ? '' : `, ${c.string} race`}.`,
  );

  // Top three places; a shared position is read as "joint".
  const podium = [...c.placements].sort((a, b) => a.position - b.position).filter((p) => p.position <= 3);
  const byPos = new Map<number, string[]>();
  for (const p of podium) byPos.set(p.position, [...(byPos.get(p.position) ?? []), p.formId]);
  for (const [pos, ids] of [...byPos.entries()].sort((a, b) => a[0] - b[0])) {
    const names = ids.map((id) => sayForm(formOf(id), id));
    const joined = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    lines.push(`${ids.length > 1 ? 'Joint ' + ORD[pos - 1]!.toLowerCase() : ORD[pos - 1] ?? `${pos}th`}: ${joined}.`);
  }

  // A record this race set (the record's best mark belongs to one of these forms).
  const rec = ctx.records.find(
    (r) => r.year === c.year && r.event === c.event && r.currentForm && c.placements.some((p) => p.formId === r.currentForm),
  );
  if (rec && rec.doScore >= 1 && rec.currentScore != null) {
    const who = sayForm(formOf(rec.currentForm!), rec.currentForm!);
    const mark = formatMark(rec.currentScore, rec.units);
    const old = rec.standingScore != null ? `${formatMark(rec.standingScore, rec.units)}${rec.standingYear ? `, set in ${rec.standingYear}` : ''}` : null;
    lines.push(
      rec.doScore === 2
        ? `And that is a new school record! ${mark} by ${who}${old ? `, beating ${old}` : ''}.`
        : `That equals the school record of ${mark}, by ${who}.`,
    );
  }

  // Who leads the year group now.
  const yearForms = ctx.standings ? Object.values(ctx.standings.forms).filter((f) => f.year === c.year) : [];
  const leaders = sortByPos(yearForms, 'yearPos').filter((f) => f.yearPos === 1 && f.total > 0);
  if (leaders.length) {
    const names = leaders.map((l) => sayForm(formOf(l.formId), l.label)).join(' and ');
    lines.push(`Leading ${yearLabel} right now: ${names}, on ${leaders[0]!.total} points.`);
  }

  return {
    heading,
    lines,
    podium: podium.map((p) => ({ position: p.position, formId: p.formId, form: formOf(p.formId) })),
    correction,
  };
}
