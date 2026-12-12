/** "Follow my form": pinned on this phone only, survives a reload, and says when the form scores. */
import { test, expect } from '@playwright/test';
import { SB } from '../urls';
import { SEASON, callFn, db } from '../helpers';
import { PHONE } from '../ui';

test('a spectator follows a form and hears when it scores', async ({ browser }) => {
  const forms = (await db.collection(`seasons/${SEASON}/forms`).where('year', '==', 'Y9').get()).docs
    .map((d) => d.data() as { id: string; label: string })
    .sort((a, b) => a.id.localeCompare(b.id));
  const mine = forms[forms.length - 1]!; // not the winner of the earlier race

  const page = await (await browser.newContext(PHONE)).newPage();
  await page.goto(`${SB}/`);
  await expect(page.getByText('Tap the star by any form to follow it')).toBeVisible();
  await page.getByRole('button', { name: `Follow ${mine.label}`, exact: true }).first().click();
  const bar = page.getByLabel('The form you follow');
  await expect(bar).toContainText(`Following ${mine.label}`);

  // It's remembered on this phone, and nothing about it was written anywhere else.
  await page.reload();
  await expect(bar).toContainText(`Following ${mine.label}`);
  expect(await page.evaluate(() => localStorage.getItem('mgs.followForm'))).toBe(mine.id);

  // The tent commits a race the followed form wins: a small toast says so.
  const order = [mine, ...forms.filter((f) => f.id !== mine.id)];
  await callFn('commitContest', {
    seasonId: SEASON,
    contestId: 'Y9__200m__A',
    placements: order.map((f, i) => ({ formId: f.id, position: i + 1 })),
  });
  await expect(page.getByRole('status').filter({ hasText: `${mine.label}: 1st in` })).toBeVisible();

  // Unfollow clears it.
  await page.getByRole('button', { name: `Stop following ${mine.label}` }).first().click();
  await expect(bar).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('mgs.followForm'))).toBeNull();
});
