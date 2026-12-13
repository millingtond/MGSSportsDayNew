/** Pre-flight: the morning checklist checks itself, and updates live as the tent fixes things. */
import { test, expect } from '@playwright/test';
import { AD } from '../urls';
import { SEASON, db, sha256 } from '../helpers';
import { adminSignIn } from '../ui';

test('pre-flight flags an event nobody can submit, and turns green once a code covers it', async ({ page }) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await db.doc(`schedule/${SEASON}`).set({
    seasonId: SEASON,
    offsetMin: 0,
    eventDate: today,
    slots: [{ time: 9 * 60, label: '100m · Year 7 · A', kind: 'track', year: 'Y7', contestIds: ['Y7__100m__A'] }],
  });

  await adminSignIn(page);
  await page.goto(`${AD}/preflight`);
  await expect(page.getByRole('heading', { name: 'Pre-flight' })).toBeVisible();
  const check = (id: string) => page.locator(`[data-check="${id}"]`);

  await expect(check('date')).toContainText('Today is Sports Day');
  await expect(check('timetable')).toContainText('Ready');
  // The specs' station codes only cover the 100m and 200m, so the field events are uncovered.
  await expect(check('codes')).toContainText('Fix');
  await expect(check('codes')).toContainText('Long Jump');
  await expect(check('admins')).toContainText(/admins? can commit|Only one person/);
  await expect(page.getByRole('status')).toContainText(/to fix/);

  // A code for the field events: the check updates without a reload.
  const events = (await db.collection(`seasons/${SEASON}/events`).get()).docs.map((d) => d.id);
  await db.doc('accessCodes/e2e-all').set({
    code: 'E2EALL', codeHash: sha256('E2EALL'), areaCode: 'Everything', eventScope: events,
    active: true, expiresAt: Date.now() + 3 * 86_400_000, maxMints: 0, mints: 0, mintedDevices: [], mintedUids: [],
  });
  await expect(check('codes')).toContainText('Ready');
  await expect(check('codes')).toContainText('covering every event');
});
