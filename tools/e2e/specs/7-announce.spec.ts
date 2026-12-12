/** Announcer: each committed result becomes a script to read out; it follows the newest result. */
import { test, expect } from '@playwright/test';
import { AD } from '../urls';
import { SEASON, callFn, db } from '../helpers';
import { adminSignIn } from '../ui';

async function yearForms(year: string) {
  return (await db.collection(`seasons/${SEASON}/forms`).where('year', '==', year).get()).docs
    .map((d) => d.data() as { id: string; label: string })
    .sort((a, b) => a.id.localeCompare(b.id));
}
const commit = (contestId: string, forms: { id: string }[]) =>
  callFn('commitContest', { seasonId: SEASON, contestId, placements: forms.map((f, i) => ({ formId: f.id, position: i + 1 })) });

test('a committed result is ready to read out, with the roster pronunciation', async ({ page }) => {
  await adminSignIn(page);
  await page.goto(`${AD}/announce`);
  await expect(page.getByRole('heading', { name: 'Announcer' })).toBeVisible();

  const y10 = await yearForms('Y10');
  await commit('Y10__100m__A', y10);
  const stage = page.locator('.stage');
  await expect(stage.getByRole('heading', { level: 3 })).toHaveText('Year 10 · 100m · A race');
  await expect(stage).toContainText('Year 10, 100 metres, A race.');
  // '10ABD/MF' is read as '10 A B D, M F'.
  const [, num, rest] = /^(\d+)(.*)$/.exec(y10[0]!.label)!;
  const spelled = `${num} ${rest!.split('/').map((p) => p.split('').join(' ')).join(', ')}`;
  await expect(stage).toContainText(`First: ${spelled}.`);

  // The roster's "Say it as" wins over the spelled-out code.
  await db.doc(`seasons/${SEASON}/forms/${y10[1]!.id}`).update({ pronounce: 'Ten, the Bravo form' });
  await expect(stage).toContainText('Second: Ten, the Bravo form.');

  // Step back to an older result: a newer one arriving doesn't move what you're reading.
  await page.keyboard.press('ArrowLeft');
  await expect(stage.getByRole('heading', { level: 3 })).not.toHaveText('Year 10 · 100m · A race');
  const reading = await stage.getByRole('heading', { level: 3 }).innerText();
  await commit('Y10__200m__A', await yearForms('Y10'));
  await expect(page.getByRole('button', { name: /2 newer results/ })).toBeVisible();
  await expect(stage.getByRole('heading', { level: 3 })).toHaveText(reading);
  await page.getByRole('button', { name: /jump to the latest/ }).click();
  await expect(stage.getByRole('heading', { level: 3 })).toHaveText('Year 10 · 200m · A race');
});
