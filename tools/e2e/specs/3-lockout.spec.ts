/** Switching a station code off in the tent locks out a phone that is already signed in. */
import { test, expect } from '@playwright/test';
import { CODES, SEASON, callFn, codeDocId, db } from '../helpers';
import { PHONE, claimStation, enterOrder } from '../ui';

test('a switched-off code is refused on the very next submission', async ({ browser }) => {
  const page = await (await browser.newContext(PHONE)).newPage();
  await claimStation(page, CODES.lock.code);
  await enterOrder(page, 'Year 10', '100m', 'A');

  // The tent disables the code while the prefect is on the review screen.
  await callFn('setCodeActive', { codeId: codeDocId('lock'), active: false });

  await page.getByRole('button', { name: 'Submit result' }).click();
  const anyway = page.getByRole('button', { name: 'Submit anyway' });
  if (await anyway.isVisible().catch(() => false)) await anyway.click();

  // Either the "not accepted" message, or (once the token refresh lands) back to the code screen.
  await expect(page.getByText(/This result was not accepted|Your station sign-in has ended/)).toBeVisible({ timeout: 20_000 });
  const q = await db.collection('submissions').where('seasonId', '==', SEASON).where('attribution.codeId', '==', codeDocId('lock')).get();
  expect(q.empty).toBe(true);
});
