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
  // The service list (the form may also show a category filter before it).
  await dialog.getByRole('combobox').filter({ has: page.locator('option', { hasText: 'سایر خدمات' }) }).selectOption('');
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

test('a signed-out visitor is asked to sign in before the booking form opens', async ({ page }) => {
  await page.goto(`/#/profile/${ARTIST_ID}`);
  await page.getByRole('button', { name: 'رزرو نوبت با این آرتیست' }).first().click();
  const auth = page.getByRole('dialog', { name: 'ورود یا ساخت حساب' });
  await expect(auth).toBeVisible();
  await expect(auth.getByText('برای رزرو نوبت ابتدا وارد حساب خود شوید.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'رزرو نوبت' })).toHaveCount(0);
  // The server refuses it too.
  const res = await page.request.post('/api/client-requests', { data: { targetId: ARTIST_ID } });
  expect(res.status()).toBe(401);
});
