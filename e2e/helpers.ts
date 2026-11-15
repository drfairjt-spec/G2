import { expect, type Page } from '@playwright/test';

/** Seeded demo accounts (src/data.ts). */
export const CLIENT_PHONE = '09120000003';
export const ARTIST_ID = 'a1';
export const DEV_CODE = '12345';

/**
 * Signs in through the API with the development code, so tests other than the
 * login test do not spend the per-phone OTP limits. The session cookie lands in
 * the page's browser context.
 */
export async function signInByApi(page: Page, phone = CLIENT_PHONE) {
  const res = await page.request.post('/api/auth/verify-otp', { data: { phone, code: DEV_CODE } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).user as { id: string; name: string };
}

/** Fails the test if the page scrolls sideways at the current viewport. */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}
