/** Editing the timetable on the day: move a race, add a row, and every board shows it. */
import { test, expect } from '@playwright/test';
import { AD, SB } from '../urls';
import { SEASON, db } from '../helpers';
import { adminSignIn } from '../ui';
type ScheduleSlot = { time: number; label: string; kind: string; area?: string; contestIds?: string[] };

test('the tent moves a race and adds prize-giving, and the public timetable follows', async ({ page, browser }) => {
  await db.doc(`schedule/${SEASON}`).set({
    seasonId: SEASON,
    offsetMin: 0,
    eventDate: '2099-07-01', // not today: the timetable shows in full, with no now/next
    slots: [
      { time: 9 * 60, label: '100m · Year 7 · A', kind: 'track', year: 'Y7', contestIds: ['Y7__100m__A'] },
      { time: 9 * 60 + 10, label: '200m · Year 7 · A', kind: 'track', year: 'Y7', contestIds: ['Y7__200m__A'] },
    ],
  });

  await adminSignIn(page);
  await page.goto(`${AD}/schedule`);
  await page.getByRole('button', { name: '✎ Edit timetable' }).click();

  // Swap the two races by moving the 100m after the 200m.
  await page.getByLabel('Time, row 1', { exact: true }).fill('09:20');
  // A row below the 200m for prize-giving; it can't be saved without a name.
  await page.getByRole('button', { name: '+ Row below' }).nth(1).click();
  await page.getByLabel('Time, row 3', { exact: true }).fill('15:30');
  await expect(page.getByLabel('Problems with the timetable')).toContainText('give it a name');
  await expect(page.getByRole('button', { name: 'Save timetable' })).toBeDisabled();
  await page.getByLabel('Name, row 3', { exact: true }).fill('Prize giving');
  await page.getByLabel('Place, row 3', { exact: true }).fill('Main field');
  await page.getByRole('button', { name: 'Save timetable' }).click();
  await expect(page.getByRole('button', { name: '✎ Edit timetable' })).toBeVisible();

  const slots = (await db.doc(`schedule/${SEASON}`).get()).get('slots') as ScheduleSlot[];
  expect(slots.map((s) => [s.time, s.label])).toEqual([
    [9 * 60 + 10, '200m · Year 7 · A'],
    [9 * 60 + 20, '100m · Year 7 · A'],
    [15 * 60 + 30, 'Prize giving'],
  ]);
  expect(slots[2]).toMatchObject({ kind: 'info', area: 'Main field' });
  expect(slots[1]!.contestIds).toEqual(['Y7__100m__A']);

  const board = await (await browser.newContext()).newPage();
  await board.goto(`${SB}/`);
  // The Records tab arrives a moment after the rest (records load second); let the tab row settle.
  await expect(board.getByRole('button', { name: 'Records', exact: true })).toBeVisible();
  await board.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(board.getByText('Prize giving')).toBeVisible();
});
