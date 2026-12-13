/** Two tent laptops: each can see which result the other is working on, so they don't collide. */
import { test, expect, type Page } from '@playwright/test';
import { AD } from '../urls';
import { ADMIN_EMAIL, SEASON, auth, db } from '../helpers';
import { adminSignIn } from '../ui';

const HELPER = { email: 'helper@mgs.e2e', password: 'e2e-helper-password' };
const SUB_ID = `${SEASON}__e2e-presence__Y10__shot__C`;

async function helperSignIn(page: Page): Promise<void> {
  await page.goto(`${AD}/`);
  await page.locator('#email').fill(HELPER.email);
  await page.locator('#password').fill(HELPER.password);
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test.beforeAll(async () => {
  // A second admin, and a result waiting in the queue for both of them.
  let uid: string;
  try {
    uid = (await auth.getUserByEmail(HELPER.email)).uid;
  } catch {
    uid = (await auth.createUser({ email: HELPER.email, password: HELPER.password })).uid;
  }
  await auth.setCustomUserClaims(uid, { admin: true });
  await db.doc(`admins/${uid}`).set({ email: HELPER.email, addedAt: Date.now() });
  const forms = (await db.collection(`seasons/${SEASON}/forms`).where('year', '==', 'Y10').get()).docs.map((d) => d.id).sort();
  await db.doc(`submissions/${SUB_ID}`).set({
    id: SUB_ID,
    seasonId: SEASON,
    contestId: 'Y10__shot__C',
    year: 'Y10',
    event: 'shot',
    string: 'C',
    placements: forms.slice(0, 3).map((formId, i) => ({ formId, position: i + 1 })),
    status: 'pending',
    attribution: { submittedByUid: 'e2e-presence', prefectName: 'Presence Prefect', areaCode: 'Shot', codeId: 'e2e-presence', deviceId: 'e2e-presence' },
    clientCreatedAt: Date.now(),
    clientSubmissionId: 'presence',
    syncedAt: Date.now(),
    winnerMark: null,
  });
});

test.afterAll(async () => {
  await db.doc(`submissions/${SUB_ID}`).delete();
});

test('a laptop amending a result shows on the other one, and the commit confirm warns', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await adminSignIn(page);
  await helperSignIn(other);
  await page.goto(`${AD}/queue`);
  await other.goto(`${AD}/queue`);

  const mine = page.locator('section.group', { hasText: 'Presence Prefect' });
  const theirs = other.locator('section.group', { hasText: 'Presence Prefect' });
  await expect(theirs.getByRole('status')).toHaveCount(0);

  await mine.getByRole('button', { name: '✎ Amend' }).click();
  await expect(theirs.getByRole('status')).toContainText(`${ADMIN_EMAIL} is amending this on another laptop`);
  await expect(mine.getByRole('status')).toHaveCount(0); // you never see yourself

  // The other laptop goes to commit it anyway: the confirm says who is in the middle of it.
  await theirs.locator('.commit-btn').first().click();
  await expect(other.locator('.overlay')).toContainText(`⚠ ${ADMIN_EMAIL} is amending this right now`);
  await other.locator('.overlay').getByRole('button', { name: 'Cancel' }).click();

  // Closing the amend dialog clears it straight away.
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(theirs.getByRole('status')).toHaveCount(0);
});
