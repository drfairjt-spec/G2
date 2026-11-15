import { test, expect } from '@playwright/test';
import { CLIENT_PHONE, DEV_CODE, expectNoHorizontalScroll } from './helpers';

test('a client signs in with a phone number and a one-time code', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'ورود / عضویت' }).first().click();

  const dialog = page.getByRole('dialog', { name: 'ورود یا ساخت حساب' });
  await dialog.getByLabel('شماره موبایل').first().fill(CLIENT_PHONE);
  await dialog.getByRole('button', { name: 'دریافت کد ورود' }).click();

  const code = dialog.getByPlaceholder('- - - - -');
  await expect(code).toBeVisible();
  await expectNoHorizontalScroll(page);
  await code.fill(DEV_CODE);
  await dialog.getByRole('button', { name: 'تأیید کد و ورود' }).click();

  await expect(dialog).toBeHidden();
  const me = await page.request.get('/api/auth/me');
  expect((await me.json()).user?.phone).toBe(CLIENT_PHONE);
  // The session survives a reload.
  await page.reload();
  await expect(page.getByRole('button', { name: 'ورود / عضویت' })).toHaveCount(0);
});

test('a wrong code is refused and the client stays signed out', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'ورود / عضویت' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'ورود یا ساخت حساب' });
  await dialog.getByLabel('شماره موبایل').first().fill('09121111111');
  await dialog.getByRole('button', { name: 'دریافت کد ورود' }).click();
  await dialog.getByPlaceholder('- - - - -').fill('99999');
  await dialog.getByRole('button', { name: 'تأیید کد و ورود' }).click();
  await expect(dialog).toBeVisible();
  const me = await page.request.get('/api/auth/me');
  expect((await me.json()).user ?? null).toBeNull();
});
