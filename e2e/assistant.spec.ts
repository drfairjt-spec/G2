import { test, expect } from '@playwright/test';
import { signInByApi, expectNoHorizontalScroll } from './helpers';

/**
 * The browser-test server runs without GEMINI_API_KEY, which is also what a
 * production server looks like when Gemini cannot be used: the assistant says
 * so up front and the input is disabled, instead of failing on every message.
 */
test('the assistant explains it is unavailable when Gemini cannot be used', async ({ page }) => {
  const st = await (await page.request.get('/api/chat/status')).json();
  expect(st).toEqual({ available: false, reason: 'not-configured' });

  await signInByApi(page, '09121111111'); // salon manager
  await page.goto('/#/assistant');
  await expect(page.getByRole('status').filter({ hasText: 'دستیار هوشمند در حال حاضر در دسترس نیست' })).toBeVisible();
  await expect(page.getByRole('textbox').last()).toBeDisabled();
  await expectNoHorizontalScroll(page);

  const res = await page.request.post('/api/chat', { data: { messages: [{ role: 'user', content: 'سلام' }] } });
  expect(res.status()).toBe(503);
  expect((await res.json()).error).toContain('در دسترس نیست');
});
