/** The public display: show control from the tent, and the rehearsal (dry-run) banner. */
import { test, expect } from '@playwright/test';
import { SB, EN, AD } from '../urls';
import { SEASON, db } from '../helpers';
import { adminSignIn } from '../ui';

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

test('a notice from the tent reaches every public board, survives Suspense, and clears', async ({ page, browser }) => {
  const board = await (await browser.newContext()).newPage();
  await board.goto(`${SB}/`);
  await expect(board.getByRole('heading', { level: 1 })).toHaveText(`Sports Day ${SEASON}`);

  await adminSignIn(page);
  await page.goto(`${AD}/`);
  await page.getByRole('button', { name: '📣 Notice on the public board' }).click();
  await page.getByLabel('Notice text').fill('Relays moved to 14:30');
  await page.getByRole('button', { name: 'Show on the board' }).click();
  await expect(board.getByText('Relays moved to 14:30')).toBeVisible();

  // Changing the board's mode keeps the notice, and the holding screen shows it too.
  await page.getByRole('button', { name: '🔒 Suspense (hide results)' }).click();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(board.getByRole('heading', { name: 'Scores under wraps' })).toBeVisible();
  await expect(board.getByText('Relays moved to 14:30')).toBeVisible();
  await page.getByRole('button', { name: '▶ Back to Live' }).click();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(board.getByRole('heading', { level: 1 })).toHaveText(`Sports Day ${SEASON}`);
  await expect(board.getByText('Relays moved to 14:30')).toBeVisible();

  // The public doc never says who posted it.
  expect(Object.keys((await db.doc(`control/${SEASON}`).get()).get('notice'))).toEqual(expect.arrayContaining(['message', 'at']));
  expect((await db.doc(`control/${SEASON}`).get()).get('notice.byName')).toBeUndefined();

  await page.locator('.notice-row').getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click();
  await expect(board.getByText('Relays moved to 14:30')).toHaveCount(0);
});
