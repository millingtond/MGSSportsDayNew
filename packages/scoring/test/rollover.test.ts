import { describe, it, expect } from 'vitest';
import type { RecordDoc } from '@mgs/config-types';
import { rollRecords } from '../src/index.js';

function rec(o: Partial<RecordDoc> & Pick<RecordDoc, 'units'>): RecordDoc {
  return {
    id: 'Y9__x',
    year: 'Y9',
    event: 'x',
    standingScore: null,
    standingHolder: null,
    standingYear: null,
    currentScore: null,
    currentForm: null,
    currentYear: 2026,
    doScore: 0,
    ...o,
  };
}
const labels: Record<string, string> = { 'Y9-AAGPH': '9AAG/PH' };
const roll = (r: RecordDoc) => rollRecords([r], { holderLabel: (id) => labels[id], nextYear: 2027 })[0]!;

describe('rollRecords (season rollover)', () => {
  it('a beaten track record (lower is better) becomes the standing record, held by the form label', () => {
    const out = roll(rec({ units: 'second', standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019, currentScore: 12.1, currentForm: 'Y9-AAGPH', doScore: 2 }));
    expect(out).toMatchObject({ standingScore: 12.1, standingHolder: '9AAG/PH', standingYear: 2026 });
  });

  it('a beaten field record (higher is better) becomes the standing record', () => {
    const out = roll(rec({ units: 'metre', standingScore: 11.5, standingHolder: '9OLD', standingYear: 2023, currentScore: 11.9, currentForm: 'Y9-AAGPH' }));
    expect(out).toMatchObject({ standingScore: 11.9, standingHolder: '9AAG/PH', standingYear: 2026 });
  });

  it('a slower time or shorter throw leaves the standing record alone', () => {
    const t = roll(rec({ units: 'second', standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019, currentScore: 12.5, currentForm: 'Y9-AAGPH' }));
    expect(t).toMatchObject({ standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019 });
    const f = roll(rec({ units: 'metre', standingScore: 11.5, standingHolder: '9OLD', standingYear: 2023, currentScore: 11.0, currentForm: 'Y9-AAGPH' }));
    expect(f).toMatchObject({ standingScore: 11.5, standingHolder: '9OLD', standingYear: 2023 });
  });

  it('an equalled record keeps its original holder and year', () => {
    const out = roll(rec({ units: 'second', standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019, currentScore: 12.3, currentForm: 'Y9-AAGPH', doScore: 1 }));
    expect(out).toMatchObject({ standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019 });
  });

  it('the first ever mark for an event sets the record', () => {
    const out = roll(rec({ units: 'metre', currentScore: 1.4, currentForm: 'Y9-AAGPH' }));
    expect(out).toMatchObject({ standingScore: 1.4, standingHolder: '9AAG/PH', standingYear: 2026 });
  });

  it('no mark this year: nothing changes, and an unknown form falls back to its id', () => {
    const none = roll(rec({ units: 'second', standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019 }));
    expect(none).toMatchObject({ standingScore: 12.3, standingHolder: '9OLD', standingYear: 2019 });
    const unknown = roll(rec({ units: 'second', standingScore: 12.3, currentScore: 12.0, currentForm: 'Y9-GONE' }));
    expect(unknown.standingHolder).toBe('Y9-GONE');
  });

  it("clears this year's marks and stamps the new year on every record", () => {
    const out = roll(rec({ units: 'second', standingScore: 12.3, currentScore: 12.0, currentForm: 'Y9-AAGPH', doScore: 2 }));
    expect(out).toMatchObject({ currentScore: null, currentForm: null, currentYear: 2027, doScore: 0 });
  });
});
