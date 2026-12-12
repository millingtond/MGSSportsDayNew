/** Tent health: every station's state at a glance, with the ones to chase first. */
import { test, expect } from '@playwright/test';
import { AD } from '../urls';
import { SEASON, CODES, db } from '../helpers';
import { adminSignIn } from '../ui';

const OVERDUE = 'Y7__200m__C'; // untouched by the other specs, and in the offline station's events

test('the tent sees which stations are sending, which are off, and which to chase', async ({ page }) => {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  test.skip(nowMin < 45, 'needs a slot 30 minutes in the past today');

  // Make today the event day, with one 200m race half an hour overdue.
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await db.doc(`schedule/${SEASON}`).set({
    seasonId: SEASON,
    offsetMin: 0,
    eventDate: today,
    slots: [{ time: nowMin - 30, label: '200m · Year 7 · C', kind: 'track', year: 'Y7', contestIds: [OVERDUE] }],
  });

  await adminSignIn(page);
  await page.goto(`${AD}/health`);
  await expect(page.getByRole('heading', { name: 'Tent health' })).toBeVisible();
  const row = (area: string) => page.locator(`tr[data-station="${area}"]`);

  // The station from the first spec sent a result: it was heard from, with a measured sync delay.
  const day = row(CODES.day.areaCode);
  await expect(day).toContainText('OK');
  await expect(day).toContainText(/just now|min ago/);
  await expect(day).toContainText('typical');

  // The switched-off code from the lockout spec.
  await expect(row(CODES.lock.areaCode)).toContainText('Off');

  // The 200m station has a race 30 minutes overdue, so it is flagged and listed first.
  const off = row(CODES.offline.areaCode);
  await expect(off).toContainText('Overdue');
  await expect(off.getByRole('link', { name: /Y7 200m C · 3\d min late/ })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toHaveAttribute('data-station', CODES.offline.areaCode);
  await expect(page.getByLabel('Results tent at a glance')).toContainText('Stations to chase');
});
