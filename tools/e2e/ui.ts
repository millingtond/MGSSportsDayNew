/** Browser steps shared by the specs, written the way a prefect or the tent uses the apps. */
import { expect, type Page } from '@playwright/test';
import { AD, EN } from './urls';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './helpers';

export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

/** Open the station's QR link and give a name: the prefect lands on "Which year group?". */
export async function claimStation(page: Page, code: string, name = 'E2E Prefect'): Promise<void> {
  await page.goto(`${EN}/?code=${code}`);
  await page.getByLabel('Your full name').fill(name);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Which year group?' })).toBeVisible();
}

/** Year → (event) → race → finishing order. Taps every form in board order; returns that order. */
export async function enterOrder(page: Page, year: string, event: string, race: string): Promise<string[]> {
  await page.getByRole('button', { name: year, exact: true }).click();
  const eventStep = page.getByRole('heading', { name: 'Which event?' });
  const raceStep = page.getByRole('heading', { name: 'Which race?' });
  await expect(eventStep.or(raceStep)).toBeVisible();
  if (await eventStep.isVisible()) await page.getByRole('button', { name: event, exact: true }).click();
  await page.locator('button.choice', { hasText: `${race} race` }).click();
  await expect(page.getByRole('heading', { name: 'Finishing order' })).toBeVisible();
  const pool = page.locator('.pool button.formbtn');
  const order: string[] = [];
  while ((await pool.count()) > 0) {
    const b = pool.first();
    order.push((await b.innerText()).trim());
    await b.click();
  }
  await page.getByRole('button', { name: 'Review →' }).click();
  await expect(page.getByRole('heading', { name: 'Check & submit' })).toBeVisible();
  return order;
}

/** Submit from the review screen, past the optional mark/name reminder. */
export async function submitResult(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Submit result' }).click();
  const saved = page.getByRole('heading', { name: 'Saved!' });
  const anyway = page.getByRole('button', { name: 'Submit anyway' });
  await expect(saved.or(anyway)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(saved).toBeVisible();
}

export async function adminSignIn(page: Page): Promise<void> {
  await page.goto(`${AD}/`);
  await page.locator('#email').fill(ADMIN_EMAIL);
  await page.locator('#password').fill(ADMIN_PASSWORD);
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}
