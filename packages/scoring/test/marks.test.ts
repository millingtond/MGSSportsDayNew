import { describe, it, expect } from 'vitest';
import { rankByMarks, pointsForContest, makeDefaultScoring } from '../src/index.js';

describe('rankByMarks (field events entered as distances)', () => {
  it('puts the longest throw first and leaves out forms with no mark', () => {
    const r = rankByMarks(
      [
        { formId: 'a', mark: 7.12 },
        { formId: 'b', mark: null },
        { formId: 'c', mark: 9.4 },
        { formId: 'd', mark: 8.05 },
        { formId: 'e', mark: undefined },
      ],
      'metre',
    );
    expect(r).toEqual([
      { formId: 'c', position: 1, mark: 9.4 },
      { formId: 'd', position: 2, mark: 8.05 },
      { formId: 'a', position: 3, mark: 7.12 },
    ]);
  });

  it('shares a place for equal marks and skips the next one (1, 2, 2, 4)', () => {
    const r = rankByMarks(
      [
        { formId: 'a', mark: 1.45 },
        { formId: 'b', mark: 1.3 },
        { formId: 'c', mark: 1.3 },
        { formId: 'd', mark: 1.2 },
      ],
      'metre',
    );
    expect(r.map((p) => p.position)).toEqual([1, 2, 2, 4]);
  });

  it('treats marks equal to the centimetre as a tie, despite floating point', () => {
    const r = rankByMarks([{ formId: 'a', mark: 0.1 + 0.2 }, { formId: 'b', mark: 0.3 }], 'metre');
    expect(r.map((p) => p.position)).toEqual([1, 1]);
  });

  it('ranks times lowest first', () => {
    const r = rankByMarks([{ formId: 'a', mark: 13.2 }, { formId: 'b', mark: 12.9 }], 'second');
    expect(r.map((p) => p.formId)).toEqual(['b', 'a']);
  });

  it('ignores zero, negative and non-numbers', () => {
    expect(rankByMarks([{ formId: 'a', mark: 0 }, { formId: 'b', mark: -1 }, { formId: 'c', mark: NaN }], 'metre')).toEqual([]);
  });

  it('a shared place scores the way the engine already scores a dead heat', () => {
    const scoring = makeDefaultScoring();
    const placements = rankByMarks([{ formId: 'a', mark: 5 }, { formId: 'b', mark: 4 }, { formId: 'c', mark: 4 }], 'metre');
    const pts = pointsForContest({ string: 'A', placements }, scoring);
    expect(pts.get('b')).toBe(pts.get('c'));
    expect(pts.get('a')!).toBeGreaterThan(pts.get('b')!);
  });
});
