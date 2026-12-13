/** Field events: the prefect types each form's best distance and the app works out the places. */
import { test, expect } from '@playwright/test';
import { AD } from '../urls';
import { CODES, SEASON, codeDocId, db, until } from '../helpers';
import { PHONE, adminSignIn, claimStation } from '../ui';

test('distances become a finishing order, ties share a place, and the tent sees the marks', async ({ page, browser }) => {
  const forms = (await db.collection(`seasons/${SEASON}/forms`).where('year', '==', 'Y8').get()).docs
    .map((d) => d.data() as { id: string; label: string; order: number })
    .sort((a, b) => a.order - b.order);
  const [f1, f2, f3] = forms;

  const phone = await (await browser.newContext(PHONE)).newPage();
  await claimStation(phone, CODES.field.code);
  await phone.getByRole('button', { name: 'Year 8', exact: true }).click();
  await phone.locator('button.choice', { hasText: 'B race' }).click();
  await expect(phone.getByRole('heading', { name: 'Best marks' })).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Enter distances' })).toHaveAttribute('aria-pressed', 'true');

  const row = (label: string) => phone.locator('.mark-row', { hasText: label });
  await phone.getByLabel(`Best mark for ${f1!.label}`).fill('8.05');
  await phone.getByLabel(`Best mark for ${f2!.label}`).fill('9.41');
  await phone.getByLabel(`Best mark for ${f3!.label}`).fill('8.05');
  await expect(row(f2!.label).locator('.mrank')).toHaveText('1st');
  await expect(row(f1!.label).locator('.mrank')).toHaveText('2nd');
  await expect(row(f3!.label).locator('.mrank')).toHaveText('2nd');
  await expect(phone.getByText('3 of 8 with a mark · 2 sharing a place')).toBeVisible();

  // A typo that can't be right blocks the review until it's fixed.
  await phone.getByLabel(`Best mark for ${forms[3]!.label}`).fill('99');
  await expect(phone.getByText(/impossibly far/)).toBeVisible();
  await expect(row(forms[3]!.label).locator('.mrank')).toHaveText(''); // a typo never takes a place
  await expect(row(f2!.label).locator('.mrank')).toHaveText('1st');
  await expect(phone.getByRole('button', { name: 'Review →' })).toBeDisabled();
  await phone.getByLabel(`Best mark for ${forms[3]!.label}`).fill('');

  await phone.getByRole('button', { name: 'Review →' }).click();
  await expect(phone.getByRole('heading', { name: 'Check & submit' })).toBeVisible();
  await expect(phone.locator('.placed-row').first()).toContainText('9.41m');
  await phone.getByRole('button', { name: 'Submit result' }).click();
  const anyway = phone.getByRole('button', { name: 'Submit anyway' });
  const saved = phone.getByRole('heading', { name: 'Saved!' });
  await expect(saved.or(anyway)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(saved).toBeVisible();

  const sub = await until(async () => {
    const q = await db.collection('submissions').where('attribution.codeId', '==', codeDocId('field')).get();
    return q.docs[0]?.data();
  }, 'the field submission');
  expect(sub.contestId).toBe('Y8__shot__B');
  expect(sub.winnerMark).toBe(9.41);
  expect(sub.placements).toEqual([
    { formId: f2!.id, position: 1, mark: 9.41 },
    { formId: f1!.id, position: 2, mark: 8.05 },
    { formId: f3!.id, position: 2, mark: 8.05 },
  ]);

  await adminSignIn(page);
  await page.goto(`${AD}/queue`);
  const group = page.locator('section.group', { hasText: 'Shot' });
  await expect(group).toContainText('9.41m');
  await expect(group).toContainText('8.05m');
});
