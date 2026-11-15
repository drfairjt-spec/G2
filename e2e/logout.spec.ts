import { test, expect } from '@playwright/test';
import { signInByApi } from './helpers';

/** Shared salon devices: signing out must not leave the account's data in browser storage. */
test("signing out removes the account's bookings and ledger from browser storage", async ({ page }) => {
  const me = await signInByApi(page);
  await page.goto('/#/inbox');
  // The inbox loaded the client's bookings and cached them.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('legendin_client_requests') || '')).toContain(me.id);

  // Simulate a dropped connection at sign-out: the app cannot re-download
  // (and so overwrite) the lists, so only an explicit clear removes them.
  await page.route(/\/api\/(client-requests|transactions|leave-requests|hiring-offers)/, r => r.abort());
  await page.getByRole('button', { name: `حساب کاربری ${me.name}` }).first().click();
  await page.getByRole('menuitem', { name: 'خروج از حساب' }).or(page.getByRole('button', { name: 'خروج از حساب' })).first().click();
  await page.getByRole('button', { name: 'خروج', exact: true }).click();

  await expect(page.getByRole('button', { name: 'ورود / عضویت' }).first()).toBeVisible();
  const stored = await page.evaluate(() => ({
    id: localStorage.getItem('legendin_logged_in_user_id'),
    requests: localStorage.getItem('legendin_client_requests') || '',
    ledger: localStorage.getItem('legendin_transactions') || '',
  }));
  expect(stored.id).toBeNull();
  expect(stored.requests).not.toContain(me.id);
  expect(stored.ledger).not.toContain(me.id);
});
