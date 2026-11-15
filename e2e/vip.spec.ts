import { test, expect } from '@playwright/test';
import { signInByApi, expectNoHorizontalScroll } from './helpers';

/**
 * Full VIP purchase against the fake gateway (e2e/fake-zarinpal.ts): the
 * browser goes to the gateway, "pays", comes back through the server callback,
 * and VIP is on only because the server verified the payment.
 */
test('a client buys VIP through the gateway and the server turns it on', async ({ page }) => {
  const me = await signInByApi(page);
  const before = await (await page.request.get('/api/auth/me')).json();
  expect(before.user.isVip).toBeFalsy();

  await page.goto(`/#/profile/${me.id}`);
  const buy = page.getByRole('button', { name: 'خرید اشتراک VIP' }).first();
  await buy.scrollIntoViewIfNeeded();
  await expect(page.getByText('درگاه آزمایشی').first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  await buy.click();
  await page.waitForURL(/[?&]payment=|#\/profile\//, { waitUntil: 'commit' });
  await expect(page.getByText('اشتراک VIP شما فعال است', { exact: false })).toBeVisible();
  // The app removed ?payment= from the address after showing the message.
  await expect(page).not.toHaveURL(/payment=/);

  const after = await (await page.request.get('/api/auth/me')).json();
  expect(after.user.isVip).toBe(true);
  expect(after.user.vipUntil).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  await expect(page.getByRole('button', { name: 'خرید اشتراک VIP' })).toHaveCount(0);
});

test('a replayed or forged callback does not grant VIP', async ({ page }) => {
  await signInByApi(page, '09120000003');
  const forged = await page.request.get('/api/payments/zarinpal/callback?Authority=A999&Status=OK', { maxRedirects: 0 });
  expect(forged.status()).toBe(303);
  expect(forged.headers().location).toContain('payment=failed');
});
