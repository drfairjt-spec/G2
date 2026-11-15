import { test, expect } from '@playwright/test';
import { ARTIST_ID, signInByApi, expectNoHorizontalScroll } from './helpers';

test('a signed-in client books a time with an artist and sees it as pending', async ({ page }) => {
  const me = await signInByApi(page);
  await page.goto(`/#/profile/${ARTIST_ID}`);
  await page.getByRole('button', { name: 'رزرو نوبت با این آرتیست' }).first().click();

  const dialog = page.getByRole('dialog', { name: 'رزرو نوبت' });
  await expect(dialog).toBeVisible();
  await expectNoHorizontalScroll(page);
  const service = 'آزمون مرورگر ' + Date.now();
  await dialog.getByRole('combobox').selectOption('');
  await dialog.getByLabel('نام خدمت').fill(service);
  const slot = dialog.getByRole('radiogroup', { name: 'ساعت نوبت' }).getByRole('radio').and(page.locator(':enabled')).first();
  await slot.click();
  await expect(slot).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'ثبت درخواست نوبت' }).click();
  await expect(dialog).toBeHidden();

  const res = await page.request.get('/api/client-requests');
  const mine = ((await res.json()) as any[]).find(r => r.serviceType === service);
  expect(mine, 'new booking stored').toBeTruthy();
  expect(mine.clientId).toBe(me.id);
  expect(mine.targetId).toBe(ARTIST_ID);
  expect(mine.status).toBe('pending');

  // It shows up in the client's bookings list.
  await page.goto('/#/inbox');
  await expect(page.getByText(service)).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('a signed-out visitor cannot book and is told to sign in', async ({ page }) => {
  await page.goto(`/#/profile/${ARTIST_ID}`);
  await page.getByRole('button', { name: 'رزرو نوبت با این آرتیست' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'رزرو نوبت' });
  await dialog.getByRole('button', { name: 'ثبت درخواست نوبت' }).click();
  await expect(page.getByText('ابتدا باید وارد حساب کاربری خود شوید', { exact: false })).toBeVisible();
  // The server refuses it too.
  const res = await page.request.post('/api/client-requests', { data: { targetId: ARTIST_ID } });
  expect(res.status()).toBe(401);
});
