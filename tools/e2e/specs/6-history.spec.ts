/** Hall of Fame: archived seasons' champions, and the live season once its champions are revealed. */
import { test, expect } from '@playwright/test';
import { SB } from '../urls';
import { SEASON, db } from '../helpers';

test('past champions and records appear in the Hall of Fame', async ({ page }) => {
  // A past season, as startSeason leaves it: archived config + its final standings.
  const live = (await db.doc(`standings/${SEASON}`).get()).data()!;
  await db.doc('seasons/2024').set({ id: '2024', label: 'MGS Sports Day 2024', status: 'archived' });
  await db.doc('standings/2024').set({
    ...live,
    seasonId: '2024',
    records: { broken: [{ recordId: 'Y7__shot', event: 'shot', year: 'Y7', formId: Object.keys(live.forms)[0], score: 9.75, units: 'metre', kind: 'beat' }] },
  });

  await page.goto(`${SB}/history`);
  await expect(page.getByRole('heading', { name: 'Hall of Fame' })).toBeVisible();
  const past = page.getByRole('region', { name: 'Sports Day 2024' });
  await expect(past).toContainText('Whole-school champions');
  await expect(past).toContainText('9.75m');
  // The live season isn't in until its champions are revealed.
  await expect(page.getByRole('region', { name: `Sports Day ${SEASON}` })).toHaveCount(0);

  await db.doc(`control/${SEASON}`).update({ mode: 'revealed', revealScope: null, updatedAt: Date.now() });
  await expect(page.getByRole('region', { name: `Sports Day ${SEASON}` })).toBeVisible();
  await db.doc(`control/${SEASON}`).update({ mode: 'live', updatedAt: Date.now() });
});
