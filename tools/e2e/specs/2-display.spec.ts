/** The public display: show control from the tent, and the rehearsal (dry-run) banner. */
import { test, expect } from '@playwright/test';
import { SB, EN } from '../urls';
import { SEASON, db } from '../helpers';

test('Suspense hides the board on the spot, and Live brings it back', async ({ page }) => {
  await page.goto(`${SB}/`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Sports Day ${SEASON}`);

  await db.doc(`control/${SEASON}`).update({ mode: 'suspense', message: null, revealScope: null, updatedAt: Date.now() });
  await expect(page.getByRole('heading', { name: 'Scores under wraps' })).toBeVisible();
  await expect(page.getByText(`Manchester Grammar School · Sports Day ${SEASON}`)).toBeVisible();
  await expect(page.getByText(/of 100 ·/)).toHaveCount(0); // no scores leak

  await db.doc(`control/${SEASON}`).update({ mode: 'live', updatedAt: Date.now() });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Sports Day ${SEASON}`);
});

test('a rehearsal season is impossible to mistake for the live event', async ({ page }) => {
  await page.goto(`${SB}/?season=e2e-dryrun`);
  await expect(page.getByText('DRY RUN — “e2e-dryrun”')).toBeVisible();
  await page.goto(`${EN}/?season=e2e-dryrun`);
  await expect(page.getByText('DRY RUN — “e2e-dryrun”')).toBeVisible();
});
