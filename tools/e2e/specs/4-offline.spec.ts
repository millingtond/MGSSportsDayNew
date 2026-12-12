/**
 * The entry app works with no signal: results save on the phone, survive a reload while still
 * offline (the service worker serves the app), and sync exactly once when signal returns.
 */
import { test, expect } from '@playwright/test';
import { CODES, SEASON, db, until } from '../helpers';
import { PHONE, claimStation, enterOrder, submitResult } from '../ui';

const CONTEST = 'Y8__200m__B';

test('offline results queue on the phone and sync once back online', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  await claimStation(page, CODES.offline.code);
  // Let the service worker install and take control, as it would after the first visit.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Which year group?' })).toBeVisible();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await ctx.setOffline(true);
  await expect(page.locator('.pill.offline')).toBeVisible();
  await enterOrder(page, 'Year 8', '200m', 'B');
  await submitResult(page);
  await expect(page.getByText(/Saved on your phone/)).toBeVisible();
  await expect(page.locator('.pill.sync')).toHaveText(/1 to sync/);

  // Reload with no signal: the app still opens and the queued result is still there.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Which year group?' })).toBeVisible();
  await expect(page.locator('.pill.sync')).toHaveText(/1 to sync/);

  await page.waitForTimeout(2000); // a spell with no signal, long enough to measure
  await ctx.setOffline(false);
  await expect(page.locator('.pill.sync')).toBeHidden({ timeout: 30_000 });
  const subs = await until(async () => {
    const q = await db.collection('submissions').where('seasonId', '==', SEASON).where('contestId', '==', CONTEST).get();
    return q.empty ? null : q.docs;
  }, 'the queued result to sync');
  expect(subs).toHaveLength(1);
  // The server stamped when it actually arrived, so the tent can see it waited on the phone.
  const sub = subs[0]!.data();
  expect(sub.syncedAt.toMillis() - sub.clientCreatedAt).toBeGreaterThanOrEqual(2000);
  await ctx.close();
});
