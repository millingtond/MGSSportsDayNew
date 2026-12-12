/**
 * The core of the day, in order: a prefect claims a station from its QR link and submits a race;
 * the results tent commits it from the Review Queue; the public scoreboard updates live.
 */
import { test, expect } from '@playwright/test';
import { SB, AD } from '../urls';
import { CODES, SEASON, db, until } from '../helpers';
import { PHONE, adminSignIn, claimStation, enterOrder, submitResult } from '../ui';

const CONTEST = 'Y9__100m__A';
let order: string[] = [];

test.describe.serial('a result, from the track to the board', () => {
  test('a prefect claims their station and submits a race', async ({ browser }) => {
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    await claimStation(page, CODES.day.code);
    await expect(page.locator('.statusbar')).toContainText(CODES.day.areaCode);

    order = await enterOrder(page, 'Year 9', '100m', 'A');
    expect(order).toHaveLength(8);
    await submitResult(page);
    await expect(page.getByText('Saved & sent to the results tent.')).toBeVisible();

    const sub = await until(async () => {
      const q = await db.collection('submissions').where('seasonId', '==', SEASON).where('contestId', '==', CONTEST).get();
      return q.docs[0]?.data();
    }, 'the submission to reach Firestore');
    expect(sub.status).toBe('pending');
    expect(sub.placements).toHaveLength(8);
    expect(sub.attribution.prefectName).toBe('E2E Prefect');
    await ctx.close();
  });

  test('the tent commits it and the public scoreboard updates live', async ({ browser }) => {
    const board = await (await browser.newContext()).newPage();
    await board.goto(`${SB}/`);
    await expect(board.getByRole('heading', { level: 1 })).toHaveText(`Sports Day ${SEASON}`);
    await expect(board.getByText(/^0 of 100/)).toBeVisible();

    const tent = await (await browser.newContext()).newPage();
    await adminSignIn(tent);
    await tent.goto(`${AD}/queue`);
    await expect(tent.getByRole('heading', { name: 'Review Queue' })).toBeVisible();
    await tent.locator('.commit-btn').first().click();
    await tent.locator('.overlay').getByRole('button', { name: 'Commit', exact: true }).click();

    await until(async () => (await db.doc(`seasons/${SEASON}/contests/${CONTEST}`).get()).get('status') === 'committed', 'the commit');
    await expect(board.getByText(/^1 of 100/)).toBeVisible();
    // The winner now leads Year 9 on the public board.
    await board.locator('nav.tabs button', { hasText: /^Y9$/ }).click();
    await expect(board.locator('.row.top').filter({ hasText: order[0]! })).toBeVisible();
    await expect(tent.locator('.commit-btn')).toHaveCount(0);
  });
});
